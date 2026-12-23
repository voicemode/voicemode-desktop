import React, { useEffect, useState } from 'react'

import { runtime } from '@deltachat-desktop/runtime-interface'
import { unknownErrorToString } from '@deltachat-desktop/shared/unknownErrorToString'
import {
  DialogBody,
  DialogContent,
  DialogFooter,
  FooterActionButton,
  FooterActions,
} from '../../Dialog'
import { DeltaInput } from '../../Login-Styles'
import { BackendRemote } from '../../../backend-com'
import { keepFirstFriend } from '../../../backend/firstFriend'
import { selectedAccountId } from '../../../ScreenController'
import useChat from '../../../hooks/chat/useChat'
import useTranslationFunction from '../../../hooks/useTranslationFunction'

import styles from './styles.module.scss'

import type {
  AgentConnectAction,
  AgentConnectResult,
  AgentConnectState,
} from '@deltachat-desktop/shared/agentSetup.js'

type Shown = Exclude<AgentConnectState, 'join' | 'opened'> | 'busy'

const LINES = {
  none: 'agent_connect_name',
  ask: 'agent_connect_ask',
  here: 'agent_connect_here',
  busy: 'agent_connect_busy',
  ring: 'agent_connect_ring',
  write: 'agent_connect_write',
  late: 'agent_connect_late',
  failed: 'agent_connect_failed',
} as const satisfies Record<Shown, string>

/** the connection that is being made: it goes on when its page is closed */
let underWay: Promise<AgentConnectResult> | null = null
/** how many of these pages are open */
let pages = 0

type Props = {
  onClose: () => void
  /** how a connection ended whose page was closed */
  connected?: AgentConnectResult
  /** opens a new page with that end */
  reopen: (connected: AgentConnectResult) => void
}

/**
 * fm: Session Kit is on this Mac. Name the agent, join it with this profile,
 * and open its chat. The app joins the invite itself and never shows it: the
 * first who joins owns the agent.
 */
export default function ConnectAgent({ onClose, connected, reopen }: Props) {
  const tx = useTranslationFunction()
  const { selectChat } = useChat()
  const accountId = selectedAccountId()
  const [state, setState] = useState<Shown | null>(
    (connected?.state as Shown | undefined) ?? null
  )
  const [text, setText] = useState(connected?.text ?? '')
  const [name, setName] = useState('Operator')

  const show = ({ state, text }: AgentConnectResult) => {
    setText(text)
    setState(state as Shown)
  }
  useEffect(() => {
    pages++
    if (underWay) {
      setState('busy')
      underWay.then(show)
    } else if (!connected) {
      runtime.agentConnect('look', '').then(({ state, text }) => {
        setState(state === 'here' || state === 'ask' ? state : 'none')
        setText(text)
      })
    }
    return () => {
      pages--
    }
  }, [connected])

  const connect = async (): Promise<AgentConnectResult> => {
    const invite = await runtime.agentConnect('invite', name.trim())
    if (invite.state !== 'join') return invite
    const chatId = await BackendRemote.rpc.secureJoin(accountId, invite.text)
    const answer = await runtime.agentConnect('finish', '')
    if (answer.state === 'ring' || answer.state === 'write') {
      selectChat(accountId, chatId)
      // an agent of one's own: the card above the chats has done its work
      await keepFirstFriend(accountId, null)
    } else {
      // the card says so, too, for whoever closes this page
      await keepFirstFriend(accountId, `late:${invite.name || name.trim()}`)
    }
    return answer
  }
  const onConnect = async () => {
    setState('busy')
    underWay = connect().catch(error => ({
      state: 'failed' as const,
      text: unknownErrorToString(error),
    }))
    const answer = await underWay
    underWay = null
    show(answer)
    // Nobody may be left with "please wait": what to press next, "Try Again"
    // or "Start Your Agent", is on this page
    if (pages === 0) reopen(answer)
  }
  const onYes = async () => {
    await runtime.agentConnect('operator', '')
    setState('none')
  }
  const onNo = () => {
    setName('Claude')
    setState('none')
  }
  const open = async (action: AgentConnectAction) => {
    const { state, text } = await runtime.agentConnect(action, '')
    if (state !== 'failed') return
    setText(text)
    setState('failed')
  }

  const joined = state === 'ring' || state === 'write'
  return (
    <>
      <DialogBody>
        <DialogContent>
          <p data-testid='agent-connect-line'>
            {state === null
              ? tx('agent_setup_ready')
              : tx(LINES[state], state === 'here' ? text : undefined)}
          </p>
          {state === 'none' && (
            <DeltaInput
              label={tx('agent_connect_name_label')}
              value={name}
              onChange={event => setName(event.target.value)}
              dataTestId='agent-connect-name'
            />
          )}
          {state === 'failed' && text && (
            <pre className={styles.plan}>{text}</pre>
          )}
          {joined && <p>{tx('agent_connect_start_hint')}</p>}
        </DialogContent>
      </DialogBody>
      <DialogFooter>
        <FooterActions align='end'>
          {state === 'ask' && (
            <>
              <FooterActionButton onClick={onNo}>
                {tx('agent_connect_ask_no')}
              </FooterActionButton>
              <FooterActionButton onClick={onYes}>
                {tx('agent_connect_ask_yes')}
              </FooterActionButton>
            </>
          )}
          {(state === 'none' || state === 'here') && (
            <FooterActionButton
              onClick={onConnect}
              disabled={state === 'none' && !name.trim()}
            >
              {tx('agent_connect')}
            </FooterActionButton>
          )}
          {(state === 'late' || state === 'failed') && (
            <FooterActionButton onClick={onConnect}>
              {tx('agent_connect_again')}
            </FooterActionButton>
          )}
          {joined && (
            <>
              <FooterActionButton onClick={() => open('sign-in')}>
                {tx('agent_connect_sign_in')}
              </FooterActionButton>
              <FooterActionButton onClick={() => open('start')}>
                {tx('agent_connect_start')}
              </FooterActionButton>
              <FooterActionButton onClick={onClose}>
                {tx('ok')}
              </FooterActionButton>
            </>
          )}
        </FooterActions>
      </DialogFooter>
    </>
  )
}
