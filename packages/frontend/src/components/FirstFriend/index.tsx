import React, { useEffect, useState } from 'react'

import { runtime } from '@deltachat-desktop/runtime-interface'
import {
  firstFriendCard,
  firstFriendName,
  lateAgentName,
} from '@deltachat-desktop/shared/fmFirstFriend'

import {
  getFirstFriend,
  keepFirstFriend,
  onFirstFriendChange,
} from '../../backend/firstFriend'
import useDialog from '../../hooks/dialog/useDialog'
import useTranslationFunction from '../../hooks/useTranslationFunction'
import Button from '../Button'
import { IconButton } from '../Icon'
import SetUpAgent from '../dialogs/SetUpAgent'

import Polly from './Polly'
import styles from './styles.module.scss'

type Props = {
  accountId: number
  /** out of sight, while a call it began goes on */
  hidden: boolean
}

/**
 * fm: the card above the chats of a profile that knows nobody yet: an agent of
 * one's own, the Operator, or our Polly where that can't be. The x removes it.
 */
export default function FirstFriend({ accountId, hidden }: Props) {
  const tx = useTranslationFunction()
  const { openDialog } = useDialog()
  const [kept, setKept] = useState<string | null>(null)

  useEffect(() => {
    let stale = false
    const read = async () => {
      const now = await getFirstFriend(accountId)
      if (!stale) setKept(now)
    }
    read()
    const off = onFirstFriendChange(read)
    return () => {
      stale = true
      off()
    }
  }, [accountId])

  const { agentSetupSupported = false } = runtime.getRuntimeInfo()
  const card = firstFriendCard(kept, agentSetupSupported)
  if (card === null) return null

  const words = (title: string, line: string) => (
    <>
      <p className={styles.title}>{title}</p>
      <p className={styles.line}>{line}</p>
    </>
  )
  const setUp = (
    <Button
      styling='primary'
      onClick={() => openDialog(SetUpAgent)}
      data-testid='first-friend-agent'
    >
      {tx('agent_setup')}
    </Button>
  )
  return (
    <section
      className={hidden ? styles.hidden : styles.card}
      aria-label={card === 'call' ? firstFriendName : tx('agent_setup')}
      data-testid='first-friend'
    >
      <IconButton
        icon='cross'
        size={14}
        className={styles.remove}
        aria-label={tx('first_friend_remove')}
        title={tx('first_friend_remove')}
        onClick={() => keepFirstFriend(accountId, null)}
        data-testid='first-friend-remove'
      />
      {card === 'call' && <Polly accountId={accountId} />}
      {card === 'own' && (
        <>
          {words(
            tx('first_friend_own'),
            tx('first_friend_own_line', firstFriendName)
          )}
          {setUp}
        </>
      )}
      {card === 'operator' && (
        <>
          {words(tx('operator_card'), tx('operator_card_line'))}
          {setUp}
          <p className={styles.small}>{tx('operator_card_small')}</p>
        </>
      )}
      {card === 'installed' && (
        <>
          {words(tx('operator_card'), tx('operator_card_installed'))}
          <Button
            styling='primary'
            onClick={() => openDialog(SetUpAgent, { ended: 'ready' })}
            data-testid='first-friend-connect'
          >
            {tx('agent_connect')}
          </Button>
        </>
      )}
      {card === 'late' && (
        <>
          {words(
            tx('operator_card_late', lateAgentName(kept)),
            tx('operator_card_late_line')
          )}
          <Button
            styling='primary'
            onClick={() =>
              openDialog(SetUpAgent, { connected: { state: 'late', text: '' } })
            }
            data-testid='first-friend-again'
          >
            {tx('agent_connect_again')}
          </Button>
        </>
      )}
    </section>
  )
}
