import React, { useCallback, useEffect, useRef, useState } from 'react'

import { runtime } from '@deltachat-desktop/runtime-interface'
import {
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogWithHeader,
  FooterActionButton,
  FooterActions,
} from '../../Dialog'
import { firstFriendInstalled } from '../../../backend/firstFriend'
import { selectedAccountId } from '../../../ScreenController'
import useDialog from '../../../hooks/dialog/useDialog'
import useTranslationFunction from '../../../hooks/useTranslationFunction'

import ConnectAgent from './ConnectAgent'

import styles from './styles.module.scss'

import type {
  AgentConnectResult,
  AgentSetupAction,
  AgentSetupState,
} from '@deltachat-desktop/shared/agentSetup.js'
import type { DialogProps } from '../../../contexts/DialogContext'

/** the line above the plan, for each state but `ready`: ConnectAgent is next */
const LINES = {
  unsupported: 'agent_setup_intel',
  offline: 'agent_setup_offline',
  plan: 'agent_setup_plan',
  refused: 'agent_setup_refused',
  slow: 'agent_setup_slow',
  waiting: 'agent_setup_waiting',
  closed: 'agent_setup_closed',
  declined: 'agent_setup_declined',
  stopped: 'agent_setup_stopped',
} as const satisfies Record<Exclude<AgentSetupState, 'ready'>, string>

/** how often to look whether the installer is still at work in its window */
const LOOK_EVERY_MS = 3000

/** how many of these pages are open */
let pages = 0
/** The installer's window is open, and nobody has seen it end: what was asked
 * of it, and the look at it while no page is open. */
let installing: {
  voice: boolean
  look: ReturnType<typeof setInterval>
} | null = null

/** The installer takes many minutes, and few wait at its page. When it ends and
 * the page was closed, `open` brings it back with that end. Not for a window
 * that somebody closed halfway: they know, and the card is there still. */
function watchInstaller(
  voice: boolean,
  open: (ended: AgentSetupState) => void
) {
  stopWatching()
  const look = setInterval(async () => {
    // an open page looks for itself
    if (pages > 0) return
    const { state } = await runtime.agentSetup('ended', voice)
    if (state === 'waiting' || pages > 0 || installing?.look !== look) return
    stopWatching()
    const { state: end } = await runtime.agentSetup('verify', voice)
    if (end !== 'closed') open(end)
  }, LOOK_EVERY_MS)
  installing = { voice, look }
}
function stopWatching() {
  clearInterval(installing?.look)
  installing = null
}

/**
 * fm: gives a person who has only the app an agent to talk to, with Session
 * Kit's own installer. Nothing is fetched or run before the first press.
 */
export default function SetUpAgent({
  onClose,
  connected,
  ended,
}: DialogProps & {
  /** how a connection ended whose page was closed: opens on the last page */
  connected?: AgentConnectResult
  /** how the installer ended while no page was open */
  ended?: AgentSetupState
}) {
  const tx = useTranslationFunction()
  const { openDialog } = useDialog()
  const accountId = selectedAccountId()
  const [state, setState] = useState<AgentSetupState | null>(
    connected ? 'ready' : (ended ?? (installing ? 'waiting' : null))
  )
  const [plan, setPlan] = useState('')
  const [voice, setVoice] = useState(installing?.voice ?? true)
  const [busy, setBusy] = useState(false)
  const running = useRef<Promise<void> | null>(null)

  const act = useCallback(
    async (action: AgentSetupAction, voice: boolean, was?: AgentSetupState) => {
      // a look at the installer's window is not worth a line on the page
      const quiet = action === 'ended'
      if (quiet && running.current) return
      const run = async () => {
        let answer = await runtime.agentSetup(action, voice)
        if (action === 'ended') {
          if (answer.state === was) return
          if (answer.state !== 'waiting') {
            answer = await runtime.agentSetup('verify', voice)
          }
        }
        setState(answer.state)
        // half a plan says nothing to anybody
        if (answer.text || answer.state === 'slow') setPlan(answer.text)
        if (answer.state === 'waiting') {
          watchInstaller(voice, ended => openDialog(SetUpAgent, { ended }))
        } else {
          stopWatching()
        }
      }
      if (!quiet) setBusy(true)
      // a look gives way; a press waits for the look to end, and is never lost
      await running.current?.catch(() => {})
      running.current = run()
      try {
        await running.current
      } finally {
        running.current = null
        if (!quiet) setBusy(false)
      }
    },
    [openDialog]
  )

  useEffect(() => {
    pages++
    return () => {
      pages--
    }
  }, [])
  useEffect(() => {
    if (state === 'ready' && !connected) firstFriendInstalled(accountId)
  }, [accountId, connected, state])

  // A window that took its time was called closed: so look on, then too.
  useEffect(() => {
    if (state !== 'waiting' && state !== 'closed') return
    const look = setInterval(() => act('ended', voice, state), LOOK_EVERY_MS)
    return () => clearInterval(look)
  }, [act, state, voice])

  const canCheck =
    state === null ||
    state === 'offline' ||
    state === 'refused' ||
    state === 'slow'
  const canInstall =
    state === 'plan' ||
    state === 'closed' ||
    state === 'declined' ||
    state === 'stopped'

  const page = (children: React.ReactNode) => (
    <DialogWithHeader
      title={tx('agent_setup')}
      onClose={onClose}
      width={640}
      dataTestid='agent-setup'
    >
      {children}
    </DialogWithHeader>
  )
  if (state === 'ready') {
    return page(
      <ConnectAgent
        onClose={onClose}
        connected={connected}
        reopen={connected => openDialog(SetUpAgent, { connected })}
      />
    )
  }

  return page(
    <>
      <DialogBody>
        <DialogContent>
          <p data-testid='agent-setup-line'>
            {busy
              ? tx('agent_setup_checking')
              : tx(state ? LINES[state] : 'agent_setup_intro')}
          </p>
          {plan && (
            <pre className={styles.plan} data-testid='agent-setup-plan'>
              {plan}
            </pre>
          )}
          {state === 'plan' && (
            <label className={styles.voice}>
              <input
                type='checkbox'
                checked={voice}
                disabled={busy}
                onChange={event => {
                  setVoice(event.target.checked)
                  act('check', event.target.checked)
                }}
              />
              {tx('agent_setup_voice')}
            </label>
          )}
        </DialogContent>
      </DialogBody>
      <DialogFooter>
        <FooterActions align='end'>
          {canCheck && (
            <FooterActionButton
              styling='primary'
              onClick={() => act('check', voice)}
              disabled={busy}
            >
              {tx('agent_setup_check')}
            </FooterActionButton>
          )}
          {canInstall && (
            <FooterActionButton
              styling='primary'
              onClick={() => act('install', voice)}
              disabled={busy}
            >
              {tx('agent_setup_install')}
            </FooterActionButton>
          )}
          {state === 'waiting' && (
            <FooterActionButton
              onClick={() => runtime.agentSetup('window', voice)}
            >
              {tx('agent_connect_show_window')}
            </FooterActionButton>
          )}
          {state === 'unsupported' && (
            <FooterActionButton styling='primary' onClick={onClose}>
              {tx('ok')}
            </FooterActionButton>
          )}
        </FooterActions>
      </DialogFooter>
    </>
  )
}
