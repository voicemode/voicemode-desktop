import { BackendRemote } from './backend-com'
import { getDeviceChatId, marknoticedChat } from './backend/chat'
import { coreWelcomeImage } from '@deltachat-desktop/shared/fmLogo'

export async function updateDeviceChat(accountId: number) {
  // fm: VoiceMode asks for no donation, as on iOS: put core's next check past
  // any date
  await BackendRemote.rpc.setConfig(
    accountId,
    'donation_request_next_check',
    '9223372036854775807' // i64::MAX
  )
  // fm: no photograph with Delta's logo in it; the welcome's words still come
  await BackendRemote.rpc.addDeviceMessage(accountId, coreWelcomeImage, null)
  // fm: Delta Chat's release note is not our words: it is marked as told and
  // never sent, also in a profile that came from a phone or a backup
  await BackendRemote.rpc.addDeviceMessage(
    accountId,
    'changelog-version-2.62.0',
    null
  )
}

export async function updateDeviceChats() {
  const selectedAccount = await BackendRemote.rpc.getSelectedAccountId()
  for (const accountId of await BackendRemote.rpc.getAllAccountIds()) {
    await updateDeviceChat(accountId)
    if (accountId !== selectedAccount) {
      const devChatId = await getDeviceChatId(accountId)
      if (devChatId) marknoticedChat(accountId, devChatId)
    }
  }
}
