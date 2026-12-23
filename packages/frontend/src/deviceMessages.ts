import { BackendRemote } from './backend-com'
import { getDeviceChatId, marknoticedChat } from './backend/chat'
import { coreWelcomeImage } from '@deltachat-desktop/shared/fmLogo'

export async function updateDeviceChat(
  accountId: number,
  skipCurrentChangelog: boolean = false
) {
  const tx = window.static_translate
  // fm: VoiceMode asks for no donation, as on iOS: put core's next check past
  // any date
  await BackendRemote.rpc.setConfig(
    accountId,
    'donation_request_next_check',
    '9223372036854775807' // i64::MAX
  )
  // fm: no photograph with Delta's logo in it; the welcome's words still come
  await BackendRemote.rpc.addDeviceMessage(accountId, coreWelcomeImage, null)
  const addDeviceMessage = async (
    label: string,
    msg: Partial<Parameters<typeof BackendRemote.rpc.addDeviceMessage>[2]>
  ) => {
    if (skipCurrentChangelog) {
      await BackendRemote.rpc.addDeviceMessage(accountId, label, null)
    } else {
      await BackendRemote.rpc.addDeviceMessage(accountId, label, {
        text: null,
        html: null,
        viewtype: null,
        file: null,
        filename: null,
        location: null,
        overrideSenderName: null,
        quotedMessageId: null,
        quotedText: null,
        ...msg,
      })
    }
  }
  await addDeviceMessage(`changelog-version-2.62.0`, {
    text: tx('update_2_6') + '\n\n' + tx('update_2_6_desktop_additions'),
  })
}

export async function updateDeviceChats() {
  const selectedAccount = await BackendRemote.rpc.getSelectedAccountId()
  for (const accountId of await BackendRemote.rpc.getAllAccountIds()) {
    await updateDeviceChat(accountId, false)
    if (accountId !== selectedAccount) {
      const devChatId = await getDeviceChatId(accountId)
      if (devChatId) marknoticedChat(accountId, devChatId)
    }
  }
}
