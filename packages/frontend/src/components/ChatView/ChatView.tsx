import styles from './styles.module.scss'
import React, {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { C } from '@deltachat/jsonrpc-client'

import MessageListAndComposer from '../message/MessageListAndComposer'
import NoChatSelected from '../NoChatSelected'
import useChat from '../../hooks/chat/useChat'
import { RecoverableCrashScreen } from '../screens/RecoverableCrashScreen'
import { Avatar } from '../Avatar'
import MailingListProfile from '../dialogs/MailingListProfile'
import { useDesktopSettingsStore } from '../../stores/settings'
import { BackendRemote, onDCEvent } from '../../backend-com'
import Button from '../Button'
import Icon, { IconButton } from '../Icon'
import useDialog from '../../hooks/dialog/useDialog'
import useOpenViewGroupDialog from '../../hooks/dialog/useOpenViewGroupDialog'
import useOpenViewProfileDialog from '../../hooks/dialog/useOpenViewProfileDialog'
import useTranslationFunction from '../../hooks/useTranslationFunction'
import { selectedAccountId } from '../../ScreenController'
import { openGuideWebxdc, openMapWebxdc } from '../../system-integration/webxdc'
import { ScreenContext } from '../../contexts/ScreenContext'
import type { ScrollToMessage } from '../../stores/chat/chat_view_reducer'
import MediaView from '../dialogs/MediaView'
import Gallery from '../Gallery'

import type { T } from '@deltachat/jsonrpc-client'
import { runtime } from '@deltachat-desktop/runtime-interface'
import { useRpcFetch } from '../../hooks/useFetch'
import { getLogger } from '@deltachat-desktop/shared/logger'
import { useChatContextMenu } from '../chat/ChatContextMenu'
import useContextMenu from '../../hooks/useContextMenu'
import { getContactStatusLine } from '../../utils/contactFreshness'
import classNames from 'classnames'
import {
  MessageMultiselectContext,
  useMessageFocusAndMultiselectContextValue,
} from '../message/focusAndMultiselect'
import { useMessageList } from '../../stores/messagelist'
import {
  callPlace,
  contactTabs,
  mediaPlace,
  hasRow,
  tabOfKey,
  type ContactTab,
} from '@deltachat-desktop/shared/contactTabs'
import { AppTab, ContactTabsRow } from './ContactTabs'
import { useContactTabs } from './useContactTabs'
import { letFilesThrough, onTabKey } from './appInTab'
import { canCall } from '../composer/Soundwave'

const log = getLogger('ChatView')

export function ChatView(
  props: Omit<
    Parameters<typeof ChatViewInner>[0],
    'accountId' | 'chatWithLinger' | 'layer'
  > & {
    accountId: T.Account['id'] | undefined
  }
) {
  const { chatWithLinger } = useChat()
  /** fm: where the tags of the apps in tabs lie, see appInTab.ts */
  const [layer, setLayer] = useState<HTMLElement | null>(null)
  useEffect(letFilesThrough, [])
  return (
    <section
      role='region'
      aria-labelledby='chat-section-heading'
      className={styles.chatAndNavbar}
    >
      {props.accountId != undefined && chatWithLinger ? (
        <ChatViewInner
          // Note that `key` has not always been here.
          // Some downstream components still try to support variable `chatId`.
          // To name a few:
          // - `hasChatChanged` in `MessageList`.
          // - `useHasChanged2(chatId)` in `Composer`.
          //
          // However, most of that code is about resetting some state,
          // so it probably can be removed.
          // We do not and should actually rely on any kind of cross-chat state.
          key={`${props.accountId}_${chatWithLinger.id}`}
          {...(props as typeof props & { accountId: typeof props.accountId })}
          chatWithLinger={chatWithLinger}
          layer={layer}
        />
      ) : (
        <>
          {/* Dummy header to reduce layout shifting
          when unselecting/selecting a chat. */}
          <nav className={styles.chatNavbar} data-tauri-drag-region></nav>
          <NoChatSelected />
        </>
      )}
      <div ref={setLayer} className={styles.appLayer} />
    </section>
  )
}
export function ChatViewInner({
  accountId,
  chatWithLinger,
  layer,
}: {
  accountId: number
  layer: HTMLElement | null
  chatWithLinger: NonNullable<ReturnType<typeof useChat>['chatWithLinger']>
}) {
  const tx = useTranslationFunction()
  const { unselectChat } = useChat()
  const { smallScreenMode } = useContext(ScreenContext)

  const messageListData = useMessageList(accountId, chatWithLinger.id)
  const messageIds = useMemo(
    () =>
      messageListData.state.messageListItems
        .filter(v => v.kind !== 'dayMarker')
        .map(v => v.msg_id),
    [messageListData.state.messageListItems]
  )
  const focusAndMultiselectContextValue =
    useMessageFocusAndMultiselectContextValue({ messageIds })
  const numSelectedMessages = focusAndMultiselectContextValue.selectedItems.size
  const showMessageMultiselectCounter = numSelectedMessages > 0

  // fm: the tabs of a chat with an agent
  const apps = useContactTabs(accountId, chatWithLinger)
  const [tab, setTab] = useState<ContactTab>('chat')
  /** the ones that were in front once: their apps run on behind the others */
  const [begun, setBegun] = useState<ContactTab[]>([])
  /** Chat is to show its newest message when it comes to the front again */
  const toBottom = useRef(false)
  /** Chat is to show this message when it comes to the front. The list's own
   * jump moved nothing: behind another tab the list is not laid out. */
  const toMessage = useRef<ScrollToMessage | null>(null)
  const selectTab = useCallback((next: ContactTab) => {
    const list = document.querySelector('#message-list')
    // not laid out under another tab: then it has no height
    if (next !== 'chat' && list && list.clientHeight > 0) {
      toBottom.current =
        list.scrollHeight - list.scrollTop - list.clientHeight < 20
      toMessage.current = null
    }
    setTab(next)
    setBegun(before => (before.includes(next) ? before : [...before, next]))
  }, [])
  useLayoutEffect(() => {
    const list = document.querySelector('#message-list')
    if (tab !== 'chat' || !list) {
      return
    }
    if (toBottom.current) {
      toBottom.current = false
      list.scrollTop = list.scrollHeight
    }
    if (toMessage.current) {
      const { msgId, scrollIntoViewArg, focus } = toMessage.current
      toMessage.current = null
      const message = document.getElementById(String(msgId))
      message?.scrollIntoView(scrollIntoViewArg)
      if (focus) {
        message?.querySelector<HTMLElement>('.roving-tabindex')?.focus()
      }
    }
  }, [tab])
  const tabs = apps === null ? [] : contactTabs(apps.facts, tab)
  const showTabs = hasRow(tabs, tab)
  const row = showTabs ? tabs.join(' ') : ''
  useEffect(() => {
    if (row === '') {
      return
    }
    const toPlace = (place: number) => {
      const next = row.split(' ')[place] as ContactTab | undefined
      if (next && !document.querySelector('dialog:modal')) {
        selectTab(next)
      }
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      const place = tabOfKey(
        {
          key: ev.key,
          meta: ev.metaKey,
          control: ev.ctrlKey,
          alt: ev.altKey,
          shift: ev.shiftKey,
        },
        runtime.getRuntimeInfo().isMac
      )
      if (place !== null) {
        ev.preventDefault()
        toPlace(place)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    // pressed while the app in the tab has the keys
    onTabKey(toPlace)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      onTabKey(undefined)
    }
  }, [row, selectTab])
  useEffect(() => {
    window.__chatCovered = tab !== 'chat'
    return () => {
      window.__chatCovered = false
    }
  }, [tab])
  // A search, a quote or a notification leads to a message: it is in Chat.
  // The list also goes to a message that was just sent, and marks that one
  // with no highlight: whoever writes in Session stays there.
  const { scrollTo } = messageListData.state.viewState
  useEffect(() => {
    if (scrollTo?.type !== 'scrollToMessage') {
      return
    }
    if (scrollTo.highlight) {
      toBottom.current = false
      if (document.querySelector('#message-list')?.clientHeight === 0) {
        toMessage.current = scrollTo
      }
      setTab('chat')
    } else {
      toBottom.current = true
    }
  }, [scrollTo])

  return (
    <>
      <nav
        className={classNames(styles.chatNavbar, {
          [styles.withTabs]: showTabs,
        })}
        data-tauri-drag-region
      >
        {smallScreenMode && (
          <span data-no-drag-region>
            <Button
              aria-label={tx('back')}
              onClick={() => unselectChat()}
              className='backButton'
              styling='borderless'
            >
              <Icon icon='arrow-left' className='backButtonIcon'></Icon>
            </Button>
          </span>
        )}
        <div className={styles.chatNavbarHeadingWrapper} data-tauri-drag-region>
          {chatWithLinger && (
            <>
              <div role='status' style={{ display: 'contents' }}>
                {showMessageMultiselectCounter && (
                  <div className={styles.messageMultiselectCounter}>
                    {tx('n_selected', numSelectedMessages.toString(), {
                      quantity: numSelectedMessages,
                    })}
                  </div>
                )}
              </div>
              <ChatHeading
                chat={chatWithLinger}
                // Why `hidden` instead of simply not rendering?
                // Because this component contains the accessible title
                // for the "ChatView" section (`id='chat-section-heading'`).
                hidden={showMessageMultiselectCounter}
              />
            </>
          )}
        </div>
        {showTabs && (
          <ContactTabsRow tabs={tabs} current={tab} onSelect={selectTab} />
        )}
        {chatWithLinger && (
          <ChatNavButtons
            chat={chatWithLinger}
            hasGuideTab={showTabs && tabs.includes('guide')}
            hasRow={showTabs}
          />
        )}
      </nav>
      <RecoverableCrashScreen reset_on_change_key={chatWithLinger.id}>
        <MessageMultiselectContext.Provider
          value={focusAndMultiselectContextValue}
        >
          <MessageListAndComposer
            accountId={accountId}
            chat={chatWithLinger}
            messageListData={messageListData}
            tab={tab}
            showChat={() => selectTab('chat')}
            callFromBox={callPlace(canCall(chatWithLinger), showTabs) === 'box'}
            pages={
              <>
                {(['session', 'guide'] as const)
                  .filter(page => begun.includes(page))
                  .map(page => (
                    <AppTab
                      // a newer Session View takes the older one's place
                      key={`${page} ${page === 'guide' ? apps?.guide : apps?.sessionView}`}
                      accountId={accountId}
                      chatId={chatWithLinger.id}
                      tab={page}
                      inFront={tab === page}
                      layer={layer}
                    />
                  ))}
                {/* only while in front: each time it shows what the chat holds now */}
                {tab === 'artifacts' && (
                  <div
                    className={styles.artifactsTab}
                    role='tabpanel'
                    data-testid='page-artifacts'
                  >
                    <Gallery chatId={chatWithLinger.id} />
                  </div>
                )}
              </>
            }
          />
        </MessageMultiselectContext.Provider>
      </RecoverableCrashScreen>
    </>
  )
}

/**
 * @param chat
 * @param firstContact The first contact of chat and null if not loaded */
function chatSubtitle(chat: T.FullChat, firstContact: T.Contact | null) {
  const tx = window.static_translate
  if (chat.id && chat.id > C.DC_CHAT_ID_LAST_SPECIAL) {
    if (chat.chatType === 'Group') {
      if (chat.contactIds.length > 1 || chat.selfInGroup) {
        return tx('n_members', [String(chat.contactIds.length)], {
          quantity: chat.contactIds.length,
        })
      } else {
        return '…'
      }
    } else if (chat.chatType === 'Mailinglist') {
      if (chat.mailingListAddress) {
        return `${tx('mailing_list')} – ${chat.mailingListAddress}`
      } else {
        return tx('mailing_list')
      }
    } else if (chat.chatType === 'InBroadcast') {
      return tx('channel')
    } else if (chat.chatType === 'OutBroadcast') {
      return tx('n_recipients', [String(chat.contactIds.length)], {
        quantity: chat.contactIds.length,
      })
    } else if (chat.contactIds.length >= 1) {
      if (chat.isSelfTalk) {
        return tx('chat_self_talk_subtitle')
      } else if (chat.isDeviceChat) {
        return tx('device_talk_subtitle')
      }
      const pendingInvite = !chat.canSend && !chat.isContactRequest
      if (pendingInvite) {
        return null
      }
      return firstContact != null
        ? getContactStatusLine(firstContact, tx, true)
        : tx('loading')
    }
  }
  return 'ErrTitle'
}

function ChatHeading({ chat, hidden }: { chat: T.FullChat; hidden: boolean }) {
  const tx = useTranslationFunction()
  const { openDialog } = useDialog()
  const openViewGroupDialog = useOpenViewGroupDialog()
  const openViewProfileDialog = useOpenViewProfileDialog()
  const accountId = selectedAccountId()

  const firstContactId: number | undefined = chat.contactIds[0]
  const firstChatContact = useRpcFetch(
    BackendRemote.rpc.getContact,
    firstContactId ? [accountId, firstContactId] : null
  )

  const onTitleClick = () => {
    if (!chat) {
      return
    }

    if (chat.chatType === 'InBroadcast' || chat.chatType === 'Mailinglist') {
      openDialog(MailingListProfile, {
        chat: chat as T.FullChat & { chatType: 'InBroadcast' | 'Mailinglist' },
        accountId,
      })
    } else if (chat.chatType === 'Group' || chat.chatType === 'OutBroadcast') {
      openViewGroupDialog(
        chat as T.FullChat & { chatType: 'Group' | 'OutBroadcast' }
      )
    } else {
      if (chat.contactIds && chat.contactIds[0]) {
        openViewProfileDialog(accountId, chat.contactIds[0])
      }
    }
  }

  let buttonLabel: string
  switch (chat.chatType) {
    case 'Single': {
      buttonLabel = tx('menu_view_profile')
      break
    }
    case 'Group': {
      // If you're no longer a member, editing the group is not possible,
      // but we don't have a better string.
      buttonLabel = tx('menu_edit_group')
      break
    }
    case 'OutBroadcast': {
      buttonLabel = tx('edit_channel')
      break
    }
    case 'InBroadcast': {
      // We don't have a more appropriate one
      buttonLabel = tx('menu_view_profile')
      break
    }
    case 'Mailinglist': {
      // We don't have a more appropriate one
      buttonLabel = tx('menu_view_profile')
      break
    }
    default: {
      buttonLabel = tx('menu_view_profile')
      log.warn(`Unknown chatType ${chat.chatType}`)
    }
  }

  const subtitle = chatSubtitle(
    chat,
    firstChatContact?.result?.ok ? firstChatContact.result.value : null
  )

  return (
    <div
      className={classNames('navbar-heading', {
        'visually-hidden': hidden,
      })}
      data-no-drag-region
    >
      <Avatar
        displayName={chat.name}
        color={chat.color}
        avatarPath={chat.profileImage || undefined}
        small
        freshness={chat.freshness}
        // Avatar is purely decorative here,
        // and is redundant accessibility-wise,
        // because we display the chat name below.
        aria-hidden={true}
      />
      <div style={{ marginInlineStart: '7px', overflow: 'hidden' }}>
        <div className='navbar-chat-name'>
          <h2 id='chat-section-heading' className='truncated'>
            {chat.name}
            <span className='visually-hidden'>
              <br />
              {tx('chat')}
            </span>
          </h2>
          <div className='chat_property_icons'>
            {chat.ephemeralTimer !== 0 && (
              <div
                className={'disapearing-messages-icon'}
                aria-label={tx('a11y_disappearing_messages_activated')}
              />
            )}
          </div>
        </div>
        {subtitle && subtitle.length && (
          <div className='navbar-chat-subtitle'>{subtitle}</div>
        )}
      </div>
      <button
        type='button'
        onClick={onTitleClick}
        aria-label={buttonLabel}
        data-testid='chat-info-button'
        className='navbar-heading-chat-info-button'
        // Ensure that it can't be tab-focused.
        disabled={hidden}
      ></button>
    </div>
  )
}

function ChatNavButtons({
  chat,
  hasGuideTab,
  hasRow,
}: {
  chat: T.FullChat
  hasGuideTab: boolean
  /** fm: with the row of tabs the call button is the soundwave in the message
   * box (composer/Soundwave.tsx), and what was sent is the row's last tab */
  hasRow: boolean
}) {
  const tx = useTranslationFunction()
  const { openMainViewContextMenu } = useChatContextMenu()
  const onClickThreeDotMenu = useCallback(
    (event: React.MouseEvent) => {
      openMainViewContextMenu(event, chat)
    },
    [openMainViewContextMenu, chat]
  )
  const chatId = chat.id
  const desktopSettingsStore = useDesktopSettingsStore()[0]
  const { openDialog } = useDialog()

  const openMediaViewDialog = useCallback(() => {
    openDialog(MediaView, {
      chatId,
    })
  }, [openDialog, chatId])

  return (
    <div className='views' data-no-drag-region>
      {mediaPlace(hasRow) === 'head' && (
        <IconButton
          onClick={openMediaViewDialog}
          aria-label={tx('apps_and_media')}
          title={tx('apps_and_media')}
          className={styles.navbarButton}
          coloring='navbar'
          icon='apps'
          size={22}
        />
      )}
      {desktopSettingsStore?.enableOnDemandLocationStreaming && (
        <IconButton
          onClick={() => openMapWebxdc(selectedAccountId(), chatId)}
          aria-label={tx('tab_map')}
          className={styles.navbarButton}
          title={tx('tab_map')}
          coloring='navbar'
          icon='map'
          size={22}
        />
      )}
      {runtime.getRuntimeInfo().target === 'electron' &&
        chat.canSend &&
        !hasGuideTab && <GuideButton chat={chat} />}
      {callPlace(canCall(chat), hasRow) === 'head' && (
        <CallButton chat={chat} />
      )}
      <IconButton
        id='three-dot-menu-button'
        className={styles.navbarButton}
        aria-label={tx('main_menu')}
        onClick={onClickThreeDotMenu}
        coloring='navbar'
        icon='more_vert'
        size={24}
      />
    </div>
  )
}

/**
 * Opens the guide the app carries, an agent's stage. Shown when a member is a
 * bot, or once the chat has its guide: a chat between people is never offered
 * one.
 */
function GuideButton({ chat }: { chat: T.FullChat }) {
  const accountId = selectedAccountId()
  const chatId = chat.id
  // a string, since the array is a new one each time the chat is read again
  const memberIds = chat.contactIds
    .filter(id => id > C.DC_CONTACT_ID_LAST_SPECIAL)
    .join(',')
  const [shown, setShown] = useState(false)

  useEffect(() => {
    let stale = false
    let shownNow = false
    let checking = false
    let again = false
    const check = async () => {
      const [guide, members] = await Promise.all([
        runtime.guideWebxdc(accountId, chatId, false),
        BackendRemote.rpc.getContactsByIds(
          accountId,
          memberIds === '' ? [] : memberIds.split(',').map(Number)
        ),
      ])
      if (!stale) {
        shownNow = guide !== null || Object.values(members).some(m => m?.isBot)
        setShown(shownNow)
      }
    }
    // one check at a time: an event that comes during a check
    // runs one more after it, however many came
    const checkSoon = () => {
      if (checking) {
        again = true
        return
      }
      checking = true
      check()
        .catch(err => log.error('guide button: check failed', err))
        .finally(() => {
          checking = false
          if (again && !stale && !shownNow) {
            again = false
            checkSoon()
          }
        })
    }
    setShown(false)
    checkSoon()
    // once shown the button stays; only a chat without it looks again
    const off = onDCEvent(accountId, 'MsgsChanged', event => {
      if (event.chatId === chatId && !shownNow) {
        checkSoon()
      }
    })
    return () => {
      stale = true
      off()
    }
  }, [accountId, chatId, memberIds])

  if (!shown) {
    return null
  }
  return (
    <IconButton
      onClick={() => openGuideWebxdc(accountId, chatId)}
      aria-label='Guide'
      title='Guide'
      className={styles.navbarButton}
      coloring='navbar'
      icon='signpost'
      size={22}
    />
  )
}

function CallButton({ chat }: { chat: T.FullChat }) {
  const tx = useTranslationFunction()
  const accountId = selectedAccountId()
  const elId = useId()

  const onContextMenu = useContextMenu(
    [
      {
        label: tx('start_audio_call'),
        icon: 'phone',
        action: () => {
          runtime.startOutgoingVideoCall(accountId, chat.id, {
            startWithCameraEnabled: false,
          })
        },
      },
      {
        label: tx('start_video_call'),
        icon: 'camera',
        action: () => {
          runtime.startOutgoingVideoCall(accountId, chat.id, {
            startWithCameraEnabled: true,
          })
        },
      },
    ],
    { 'aria-labelledby': elId }
  )

  return (
    <IconButton
      id={elId}
      aria-label={tx('start_call')}
      title={tx('start_call')}
      className={styles.navbarButton}
      onClick={onContextMenu}
      coloring='navbar'
      icon='phone'
      size={18}
    />
  )
}
