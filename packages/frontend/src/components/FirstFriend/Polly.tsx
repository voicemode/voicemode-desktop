import React, { useEffect, useRef, useState } from 'react'

import { runtime } from '@deltachat-desktop/runtime-interface'
import {
  firstFriendColor,
  firstFriendName,
} from '@deltachat-desktop/shared/fmFirstFriend'
import { getLogger } from '@deltachat-desktop/shared/logger'

import { BackendRemote, onDCEvent } from '../../backend-com'
import { joinFirstFriend, keepFirstFriend } from '../../backend/firstFriend'
import useChat from '../../hooks/chat/useChat'
import useTranslationFunction from '../../hooks/useTranslationFunction'
import { Avatar } from '../Avatar'
import Button from '../Button'

import styles from './styles.module.scss'

const log = getLogger('Polly')

/** a call that rang this long and was not taken: all lines are busy */
const RANG_MS = 20_000

const LINES = {
  ready: 'first_friend_line',
  joining: 'first_friend_joining',
  late: 'first_friend_late_line',
  busy: 'first_friend_busy_line',
} as const

/**
 * fm: our agent, which says back what it hears. Nothing is sent before the
 * press.
 */
export default function Polly({ accountId }: { accountId: number }) {
  const tx = useTranslationFunction()
  const { selectChat } = useChat()
  const [call, setCall] = useState<keyof typeof LINES>('ready')
  const ringing = useRef<{ chatId: number; since: number } | null>(null)
  const shown = useRef(true)

  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])

  useEffect(() => {
    const off = [
      onDCEvent(accountId, 'OutgoingCallAccepted', ({ chat_id }) => {
        if (chat_id !== ringing.current?.chatId) return
        ringing.current = null
        keepFirstFriend(accountId, 'called')
      }),
      // not taken: our agent's lines are busy, or the person changed their mind
      onDCEvent(accountId, 'CallEnded', async ({ chat_id, msg_id }) => {
        const rang = ringing.current
        if (chat_id !== rang?.chatId) return
        ringing.current = null
        const long = Date.now() - rang.since > RANG_MS
        const { state } = await BackendRemote.rpc.callInfo(accountId, msg_id)
        if (long || state.kind === 'Declined') setCall('busy')
      }),
    ]
    return () => off.forEach(stop => stop())
  }, [accountId])

  const onCall = async () => {
    setCall('joining')
    const chatId = await joinFirstFriend(accountId).catch(error => {
      log.error('could not join the first friend', error)
      return null
    })
    // removed, or another profile is open: no call out of nowhere
    if (!shown.current) return
    setCall(chatId === null ? 'late' : 'ready')
    if (chatId === null) return
    selectChat(accountId, chatId)
    ringing.current = { chatId, since: Date.now() }
    runtime.startOutgoingVideoCall(accountId, chatId, {
      startWithCameraEnabled: false,
    })
  }

  const name = firstFriendName
  const joining = call === 'joining'
  const unanswered = call === 'late' || call === 'busy'
  return (
    <>
      <div className={styles.friend}>
        <Avatar small displayName={name} color={firstFriendColor} aria-hidden />
        <p className={styles.title}>
          {unanswered ? tx('first_friend_late', name) : name}
        </p>
      </div>
      <p className={styles.line} role='status'>
        {tx(LINES[call])}
      </p>
      <Button
        styling='primary'
        onClick={onCall}
        disabled={joining}
        data-testid='first-friend-call'
      >
        {unanswered ? tx('first_friend_again') : tx('start_call')}
      </Button>
      {!unanswered && (
        <p className={styles.small} data-hidden={joining}>
          {tx('first_friend_nothing_sent')}
        </p>
      )}
    </>
  )
}
