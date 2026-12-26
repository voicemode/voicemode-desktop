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
import { getChatInfoByEmail } from '../../../backend/chat'
import {
  acceptOnOtherDevices,
  keepFirstFriend,
} from '../../../backend/firstFriend'
import { selectedAccountId } from '../../../ScreenController'
import useChat from '../../../hooks/chat/useChat'
import useTranslationFunction from '../../../hooks/useTranslationFunction'

import AgentSteps from './AgentSteps'

import styles from './styles.module.scss'

import type {
  AgentConnectResult,
  AgentConnectState,
} from '@deltachat-desktop/shared/agentSetup.js'

type Shown =
  | Exclude<
      AgentConnectState,
      'join' | 'opened' | 'idle' | 'starting' | 'hears'
    >
  | 'busy'

const LINES = {
  none: 'agent_connect_name',
  ask: 'agent_connect_ask',
  here: 'agent_connect_here',
  busy: 'agent_connect_busy',
  late: 'agent_connect_late',
  failed: 'agent_connect_failed',
} as const satisfies Record<Exclude<Shown, 'ring' | 'write'>, string>

/** Whether this profile met the agent on this Mac already */
async function met(accountId: number, address: string): Promise<boolean> {
  const { chatId } = await getChatInfoByEmail(accountId, address)
  if (chatId === null) return false
  // it can't, until both sides have met
  return (await BackendRemote.rpc.getFullChatById(accountId, chatId)).canSend
}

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
  const [name, setName] = useState(connected?.name ?? 'Operator')
  /** an agent that is here already: it may become the Operator, or just has */
  const [offer, setOffer] = useState<'ask' | 'done' | null>(null)

  const show = ({ state, text, name }: AgentConnectResult) => {
    setText(text)
    if (name) setName(name)
    setState(state as Shown)
  }
  useEffect(() => {
    pages++
    if (underWay) {
      setState('busy')
      underWay.then(show)
    } else if (!connected) {
      runtime
        .agentConnect('look', '')
        .then(async ({ state, text, ask, bot }) => {
          setText(text)
          setOffer(state === 'here' && ask ? 'ask' : null)
          if (bot && (await met(accountId, bot.address).catch(() => false))) {
            setName(text)
            setState(bot.voice ? 'ring' : 'write')
          } else {
            setState(state === 'here' || state === 'ask' ? state : 'none')
          }
        })
    }
    return () => {
      pages--
    }
  }, [accountId, connected])

  const connect = async (): Promise<AgentConnectResult> => {
    const invite = await runtime.agentConnect('invite', name.trim())
    if (invite.state !== 'join') return invite
    const chatId = await BackendRemote.rpc.secureJoin(accountId, invite.text)
    const answer = await runtime.agentConnect('finish', '')
    if (answer.state === 'ring' || answer.state === 'write') {
      selectChat(accountId, chatId)
      await acceptOnOtherDevices(accountId, chatId)
      // an agent of one's own: the card above the chats has done its work
      await keepFirstFriend(accountId, null)
    } else {
      // the card says so, too, for whoever closes this page
      await keepFirstFriend(accountId, `late:${invite.name || name.trim()}`)
    }
    return { ...answer, name: invite.name || name.trim() }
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
    const answer = await runtime.agentConnect('operator', '')
    if (answer.state === 'here') setOffer('done')
    // one that is connected stays on its steps
    if (answer.state !== 'here' || state === 'here') show(answer)
  }
  const onNo = () => {
    setName('Claude')
    setState('none')
  }
  if (state === 'ring' || state === 'write') {
    return (
      <AgentSteps
        name={name}
        voice={state === 'ring'}
        offer={offer}
        onYes={onYes}
        onFailed={show}
        onClose={onClose}
      />
    )
  }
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
          {state === 'here' && offer && (
            <p data-testid='agent-connect-offer'>
              {offer === 'ask'
                ? tx('agent_connect_offer')
                : tx('agent_connect_offer_done')}
            </p>
          )}
        </DialogContent>
      </DialogBody>
      <DialogFooter>
        <FooterActions align='end'>
          {state === 'ask' && (
            <>
              <FooterActionButton onClick={onNo}>
                {tx('agent_connect_ask_no')}
              </FooterActionButton>
              <FooterActionButton styling='primary' onClick={onYes}>
                {tx('agent_connect_ask_yes')}
              </FooterActionButton>
            </>
          )}
          {state === 'here' && offer === 'ask' && (
            <FooterActionButton onClick={onYes}>
              {tx('agent_connect_ask_yes')}
            </FooterActionButton>
          )}
          {(state === 'none' || state === 'here') && (
            <FooterActionButton
              styling='primary'
              onClick={onConnect}
              disabled={state === 'none' && !name.trim()}
            >
              {tx('agent_connect')}
            </FooterActionButton>
          )}
          {(state === 'late' || state === 'failed') && (
            <FooterActionButton styling='primary' onClick={onConnect}>
              {tx('agent_connect_again')}
            </FooterActionButton>
          )}
        </FooterActions>
      </DialogFooter>
    </>
  )
}
