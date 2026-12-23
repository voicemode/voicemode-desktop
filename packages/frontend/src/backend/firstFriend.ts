import {
  firstFriendInviteUrl,
  firstFriendKey,
  pickFirstFriendInvite,
} from '@deltachat-desktop/shared/fmFirstFriend'

import { BackendRemote, onDCEvent } from '../backend-com'

import type { FirstFriendKept } from '@deltachat-desktop/shared/fmFirstFriend'

const INVITE_MS = 3_000
const JOIN_MS = 30_000

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

const changes = new EventTarget()

export function getFirstFriend(accountId: number): Promise<string | null> {
  return BackendRemote.rpc.getConfig(accountId, firstFriendKey)
}

export async function keepFirstFriend(
  accountId: number,
  kept: FirstFriendKept
): Promise<void> {
  await BackendRemote.rpc.setConfig(accountId, firstFriendKey, kept)
  changes.dispatchEvent(new Event('change'))
}

/** Returns the function that stops it. */
export function onFirstFriendChange(callback: () => void): () => void {
  changes.addEventListener('change', callback)
  return () => changes.removeEventListener('change', callback)
}

async function askForInvite(accountId: number): Promise<string> {
  // the core may answer with a copy it kept for weeks: a new address each time
  const url = `${firstFriendInviteUrl}?at=${Date.now()}`
  const answer = await Promise.race([
    BackendRemote.rpc
      .getHttpResponse(accountId, url)
      .then(({ blob }) => atob(blob))
      .catch(() => null),
    wait(INVITE_MS).then(() => null),
  ])
  return pickFirstFriendInvite(answer)
}

/**
 * fm: meets our agent, by its invite. The chat's id once a call can go out, or
 * null when it did not answer in time.
 */
export async function joinFirstFriend(
  accountId: number
): Promise<number | null> {
  const joined = new Set<number>()
  const off = onDCEvent(
    accountId,
    'SecurejoinJoinerProgress',
    ({ contactId, progress }) => {
      if (progress === 1000) joined.add(contactId)
    }
  )
  try {
    const invite = await askForInvite(accountId)
    const chatId = await BackendRemote.rpc.secureJoin(accountId, invite)
    const read = () => BackendRemote.rpc.getFullChatById(accountId, chatId)
    const { canSend, contactIds } = await read()
    // they met before, by the site's button or an earlier press
    if (canSend) return chatId
    for (const end = Date.now() + JOIN_MS; Date.now() < end; await wait(250)) {
      if (contactIds.some(id => joined.has(id))) return chatId
    }
    return (await read()).canSend ? chatId : null
  } finally {
    off()
  }
}
