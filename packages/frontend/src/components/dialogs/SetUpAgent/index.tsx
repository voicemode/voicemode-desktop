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
  waiting: 'agent_setup_waiting',
  declined: 'agent_setup_declined',
  stopped: 'agent_setup_stopped',
} as const satisfies Record<Exclude<AgentSetupState, 'ready'>, string>

/** how often to look whether the installer's window wrote its exit code */
const LOOK_EVERY_MS = 3000

/**
 * fm: gives a person who has only the app an agent to talk to, with Session
 * Kit's own installer. Nothing is fetched or run before the first press.
 */
export default function SetUpAgent({
  onClose,
  connected,
}: DialogProps & {
  /** how a connection ended whose page was closed: opens on the last page */
  connected?: AgentConnectResult
}) {
  const tx = useTranslationFunction()
  const { openDialog } = useDialog()
  const [state, setState] = useState<AgentSetupState | null>(
    connected ? 'ready' : null
  )
  const [plan, setPlan] = useState('')
  const [voice, setVoice] = useState(true)
  const [busy, setBusy] = useState(false)
  const running = useRef<Promise<void> | null>(null)

  const act = useCallback(async (action: AgentSetupAction, voice: boolean) => {
    // a look at the installer's window is not worth a line on the page
    const quiet = action === 'ended' || action === 'verify'
    if (quiet && running.current) return
    const run = async () => {
      let answer = await runtime.agentSetup(action, voice)
      if (action === 'ended') {
        if (answer.state === 'waiting') return
        answer = await runtime.agentSetup('verify', voice)
      }
      setState(answer.state)
      if (answer.text) setPlan(answer.text)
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
  }, [])

  // The window may be closed before the installer ends, and then there is no
  // exit code: so ask again, too, each time the person comes back to the app.
  useEffect(() => {
    if (state !== 'waiting') return
    const look = setInterval(() => act('ended', voice), LOOK_EVERY_MS)
    const back = () => act('verify', voice)
    window.addEventListener('focus', back)
    return () => {
      clearInterval(look)
      window.removeEventListener('focus', back)
    }
  }, [act, state, voice])

  const canInstall =
    state === 'plan' ||
    state === 'waiting' ||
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
          {(state === null || state === 'offline' || state === 'refused') && (
            <FooterActionButton
              onClick={() => act('check', voice)}
              disabled={busy}
            >
              {tx('agent_setup_check')}
            </FooterActionButton>
          )}
          {canInstall && (
            <FooterActionButton
              onClick={() => act('install', voice)}
              disabled={busy}
            >
              {tx('agent_setup_install')}
            </FooterActionButton>
          )}
          {state === 'unsupported' && (
            <FooterActionButton onClick={onClose}>
              {tx('ok')}
            </FooterActionButton>
          )}
        </FooterActions>
      </DialogFooter>
    </>
  )
}
