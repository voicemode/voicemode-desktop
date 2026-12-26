import { useEffect, useState } from 'react'
import { runtime } from '@deltachat-desktop/runtime-interface'
import { getLogger } from '@deltachat-desktop/shared/logger'
import {
  newestSessionView,
  tabFacts,
  type TabFacts,
} from '@deltachat-desktop/shared/contactTabs'
import { BackendRemote, onDCEvent } from '../../backend-com'
import type { T } from '@deltachat/jsonrpc-client'

const log = getLogger('useContactTabs')

export type ChatApps = {
  facts: TabFacts
  sessionView: number | null
  guide: number | null
}

/** fm: what a chat's row of tabs hangs on, looked at again whenever the chat
 * or its people change. null until the first look, and where an app can't run
 * in a tab. */
export function useContactTabs(
  accountId: number,
  chat: T.FullChat
): ChatApps | null {
  const [apps, setApps] = useState<ChatApps | null>(null)
  const chatId = chat.id
  // strings, since both are new objects each time the chat is read again
  const memberIds = chat.contactIds.join(',')
  const kind = JSON.stringify([
    chat.chatType,
    chat.isContactRequest,
    chat.isSelfTalk,
    chat.isDeviceChat,
    chat.canSend,
  ])

  useEffect(() => {
    if (runtime.getRuntimeInfo().target !== 'electron') {
      return
    }
    const [chatType, isContactRequest, isSelfTalk, isDeviceChat, canSend] =
      JSON.parse(kind)
    const names = new Map<number, string | null>()
    let lastApps: string | null = null
    let found = { sessionView: null, guide: null } as Pick<
      ChatApps,
      'sessionView' | 'guide'
    >
    let stale = false
    let checking = false
    let again = false

    const check = async () => {
      const rpc = BackendRemote.rpc
      const [ids, members] = await Promise.all([
        rpc.getChatMedia(accountId, chatId, 'Webxdc', null, null),
        rpc.getContactsByIds(
          accountId,
          memberIds === '' ? [] : memberIds.split(',').map(Number)
        ),
      ])
      // most messages bring no app: which ones they are is asked once
      if (ids.join(',') !== lastApps) {
        const [sessionView, guide] = await Promise.all([
          newestSessionView(ids, async id => {
            if (!names.has(id)) {
              names.set(
                id,
                (await rpc.getWebxdcInfo(accountId, id)).name ?? null
              )
            }
            return names.get(id) ?? null
          }),
          runtime.guideWebxdc(accountId, chatId, false),
        ])
        found = { sessionView, guide }
        lastApps = ids.join(',')
      }
      if (!stale) {
        setApps({
          ...found,
          facts: tabFacts(
            { chatType, isContactRequest, isSelfTalk, isDeviceChat, canSend },
            Object.values(members),
            {
              hasSessionView: found.sessionView !== null,
              hasGuide: found.guide !== null,
            }
          ),
        })
      }
    }
    // one look at a time: whatever happens during one brings one more after it
    const checkSoon = () => {
      if (checking) {
        again = true
        return
      }
      checking = true
      check()
        .catch(err => log.error('looking for the tabs failed', err))
        .finally(() => {
          checking = false
          if (again && !stale) {
            again = false
            checkSoon()
          }
        })
    }
    checkSoon()
    const ofThisChat = (event: { chatId: number }) => {
      if (event.chatId === chatId || event.chatId === 0) {
        checkSoon()
      }
    }
    const off = [
      onDCEvent(accountId, 'MsgsChanged', ofThisChat),
      onDCEvent(accountId, 'IncomingMsg', ofThisChat),
      onDCEvent(accountId, 'ContactsChanged', checkSoon),
    ]
    return () => {
      stale = true
      off.forEach(stop => stop())
    }
  }, [accountId, chatId, memberIds, kind])

  return apps
}
