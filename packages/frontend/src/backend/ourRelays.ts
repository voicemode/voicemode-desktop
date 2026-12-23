import { ourRelays } from '@deltachat-desktop/shared/fmRelays'

import { BackendRemote } from '../backend-com'

/**
 * fm: with this list core starts a new profile on the one that answers first
 * and adds the others, up to three. A space stands between two names.
 */
const RELAY_LIST_KEY = 'test_relay_set'

export async function startOnOurRelays(accountId: number): Promise<void> {
  await BackendRemote.rpc.setConfig(
    accountId,
    RELAY_LIST_KEY,
    ourRelays.join(' ')
  )
}

/** A profile made on our relays gets the names this version of the app knows. */
export async function refreshOurRelays(accountId: number): Promise<void> {
  if (await BackendRemote.rpc.getConfig(accountId, RELAY_LIST_KEY)) {
    await startOnOurRelays(accountId)
  }
}
