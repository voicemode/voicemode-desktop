import React, { useId } from 'react'
import { C } from '@deltachat/jsonrpc-client'
import type { T } from '@deltachat/jsonrpc-client'
import { runtime } from '@deltachat-desktop/runtime-interface'

import useContextMenu from '../../hooks/useContextMenu'
import useTranslationFunction from '../../hooks/useTranslationFunction'
import { selectedAccountId } from '../../ScreenController'

/** Whether a call can be placed in this chat. Calls are only implemented on
 * Electron; Tauri and Browser runtimes do not implement
 * `startOutgoingVideoCall`. Core only allows placing calls in chats of type
 * "single" (but not e.g. in groups consisting of 2 members).
 * https://github.com/chatmail/core/blob/738dc5ce197f589131479801db2fbd0fb0964599/src/calls.rs#L147 */
export function canCall(chat: T.FullChat): boolean {
  return (
    runtime.getRuntimeInfo().target === 'electron' &&
    chat.canSend &&
    chat.isEncrypted &&
    chat.chatType === 'Single' &&
    chat.contactIds.some(id => id > C.DC_CONTACT_ID_LAST_SPECIAL)
  )
}

/** The iPhone's five bars, in its square of 24 */
const BARS = [
  [3, 10.5, 13.5],
  [7.5, 7.5, 16.5],
  [12, 4, 20],
  [16.5, 7.5, 16.5],
  [21, 10.5, 13.5],
]

/**
 * fm: the one call button of a chat with the row of tabs, as on the iPhone: a
 * click calls by voice, and the other button of the mouse offers what the
 * head's phone offers, a call with or without the camera.
 */
export function Soundwave({ chat }: { chat: T.FullChat }) {
  const tx = useTranslationFunction()
  const accountId = selectedAccountId()
  const elId = useId()
  const call = (startWithCameraEnabled: boolean) =>
    runtime.startOutgoingVideoCall(accountId, chat.id, {
      startWithCameraEnabled,
    })

  const onContextMenu = useContextMenu(
    [
      {
        label: tx('start_audio_call'),
        icon: 'phone',
        action: () => call(false),
      },
      {
        label: tx('start_video_call'),
        icon: 'camera',
        action: () => call(true),
      },
    ],
    { 'aria-labelledby': elId }
  )

  return (
    <button
      type='button'
      id={elId}
      className='soundwave-button'
      data-testid='soundwave'
      aria-label={tx('soundwave_call', chat.name)}
      title={tx('soundwave_call', chat.name)}
      onClick={() => call(false)}
      onContextMenu={onContextMenu}
    >
      <svg viewBox='0 0 24 24' aria-hidden='true'>
        {BARS.map(([x, top, bottom]) => (
          <line key={x} x1={x} y1={top} x2={x} y2={bottom} />
        ))}
      </svg>
    </button>
  )
}
