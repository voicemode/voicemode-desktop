import React, { useEffect, useState } from 'react'

import { runtime } from '@deltachat-desktop/runtime-interface'
import { agentStep } from '@deltachat-desktop/shared/agentSetup.js'
import {
  DialogBody,
  DialogContent,
  DialogFooter,
  FooterActionButton,
  FooterActions,
} from '../../Dialog'
import useTranslationFunction from '../../../hooks/useTranslationFunction'

import type {
  AgentConnectResult,
  AgentStep,
} from '@deltachat-desktop/shared/agentSetup.js'

/** how often to look where the agent stands */
const LOOK_EVERY_MS = 3000

type Props = {
  /** the agent's */
  name: string
  /** it can hear and speak on a call */
  voice: boolean
  /** an agent from before the Operator: it may become it, or just has */
  offer: 'ask' | 'done' | null
  onYes: () => void
  onFailed: (answer: AgentConnectResult) => void
  onClose: () => void
}

/**
 * fm: the agent is connected. One button at a time, until it hears; then the
 * page says that it is ready, by itself.
 */
export default function AgentSteps({
  name,
  voice,
  offer,
  onYes,
  onFailed,
  onClose,
}: Props) {
  const tx = useTranslationFunction()
  const [step, setStep] = useState<AgentStep | null>(null)

  useEffect(() => {
    let next: ReturnType<typeof setTimeout>
    let closed = false
    const look = async () => {
      const asked = Date.now()
      const saw = await runtime.agentConnect('stand', '')
      if (closed) return
      setStep(was => agentStep(was, saw, asked))
      next = setTimeout(look, LOOK_EVERY_MS)
    }
    look()
    return () => {
      closed = true
      clearTimeout(next)
    }
  }, [])

  const act = async (action: 'start' | 'window') => {
    const answer = await runtime.agentConnect(action, '')
    if (answer.state === 'failed') onFailed(answer)
  }
  const onStart = () => {
    setStep({ at: 'starting', pressed: Date.now() })
    act('start')
  }

  const at = step?.at
  const who = name === 'Operator' ? tx('operator_card') : name
  return (
    <>
      <DialogBody>
        <DialogContent>
          <p data-testid='agent-connect-line'>
            {!at && tx('agent_setup_checking')}
            {at === 'start' &&
              tx(
                step?.missed
                  ? 'agent_connect_no_window'
                  : 'agent_connect_start_line'
              )}
            {at === 'starting' && tx('agent_connect_starting')}
            {at === 'signed-out' && tx('agent_connect_signed_out')}
            {at === 'ready' &&
              tx(voice ? 'agent_connect_ready' : 'agent_connect_ready_write', [
                who,
              ])}
          </p>
          {at === 'start' && step?.signedOut && !step.missed && (
            <p data-testid='agent-connect-sign-in'>
              {tx('agent_connect_sign_in_first')}
            </p>
          )}
          {at === 'starting' && <p>{tx('agent_connect_folder')}</p>}
          {at === 'ready' && <p>{tx('agent_connect_window_open')}</p>}
          {offer && (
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
          {offer === 'ask' && (
            <FooterActionButton onClick={onYes}>
              {tx('agent_connect_ask_yes')}
            </FooterActionButton>
          )}
          {(at === 'starting' || at === 'signed-out') && step?.window && (
            <FooterActionButton onClick={() => act('window')}>
              {tx('agent_connect_show_window')}
            </FooterActionButton>
          )}
          {at === 'start' && (
            <FooterActionButton styling='primary' onClick={onStart}>
              {tx('agent_connect_start')}
            </FooterActionButton>
          )}
          {at === 'ready' && (
            <FooterActionButton styling='primary' onClick={onClose}>
              {tx('ok')}
            </FooterActionButton>
          )}
        </FooterActions>
      </DialogFooter>
    </>
  )
}
