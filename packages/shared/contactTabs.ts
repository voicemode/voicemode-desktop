// fm: the tabs of a chat with an agent, by the iPhone app's rules
// (voicemode-app-ios: AgentMark, ContactTabs, SessionViewXdc). Which tabs a
// chat gets, who is an agent, and which app is a Session View.

/** The row's order */
export const CONTACT_TABS = ['chat', 'session', 'guide', 'artifacts'] as const
export type ContactTab = (typeof CONTACT_TABS)[number]

/** Whether the chat's message box stands in this tab. In Session it is the
 * chat's own: what is typed there goes to the agent as a message. */
export const hasBox = (tab: ContactTab): boolean =>
  tab === 'chat' || tab === 'session'

const AGENT_WORDS = 'agent on voicemode'

/** Whether a contact is shown as an agent: it is a bot, or its status starts
 * with "Agent on VoiceMode". Anybody can type these words, so only a view may
 * hang on the answer; never a call answered, a chat accepted or a key. */
export function isAgent(isBot: boolean, status: string): boolean {
  if (isBot) return true
  const text = status.trimStart().toLowerCase()
  if (!text.startsWith(AGENT_WORDS)) return false
  // a letter or a digit right after them makes another word
  return !/^[\p{L}\p{N}]/u.test(text.slice(AGENT_WORDS.length))
}

/** What is known about one chat */
export type TabFacts = {
  isMultiUser: boolean
  /** Saved Messages, the device chat, a mailing list or a channel: neither a
   * person nor a group. Or a request: a stranger's status can say anything,
   * and earns no tab before it is accepted. */
  isNeither: boolean
  /** one-to-one: the contact is an agent; otherwise some member is */
  agent: boolean
  hasGuide: boolean
  hasSessionView: boolean
  canSend: boolean
}

/** The facts of a chat as core gives it, for the page and the main process */
export function tabFacts(
  chat: {
    chatType: string
    isContactRequest: boolean
    isSelfTalk: boolean
    isDeviceChat: boolean
    canSend: boolean
  },
  members: ({ id: number; isBot: boolean; status: string } | undefined)[],
  has: Pick<TabFacts, 'hasGuide' | 'hasSessionView'>
): TabFacts {
  const isSingle = chat.chatType === 'Single'
  return {
    ...has,
    isMultiUser: !isSingle,
    isNeither:
      chat.isContactRequest ||
      chat.isSelfTalk ||
      chat.isDeviceChat ||
      (!isSingle && chat.chatType !== 'Group'),
    // core's own contacts, me among them, have ids up to 9
    agent: members.some(m => m && m.id > 9 && isAgent(m.isBot, m.status)),
    canSend: chat.canSend,
  }
}

function gives(facts: TabFacts, tab: ContactTab): boolean {
  switch (tab) {
    case 'chat':
    case 'artifacts':
      return true
    case 'session':
      return (
        !facts.isNeither &&
        !facts.isMultiUser &&
        (facts.agent || facts.hasSessionView)
      )
    case 'guide':
      // one already there can be looked at; a new one needs a send
      return (
        !facts.isNeither && (facts.hasGuide || (facts.agent && facts.canSend))
      )
  }
}

/** A chat's tabs, in the row's order. `current`, the one in front, stays even
 * when the facts no longer give it. */
export function contactTabs(
  facts: TabFacts,
  current: ContactTab = 'chat'
): ContactTab[] {
  return CONTACT_TABS.filter(tab => tab === current || gives(facts, tab))
}

/** A chat with a person looks as it always did: a row only where there is
 * more than the chat and what was sent in it. While another tab than Chat is
 * in front the row stays, whatever the facts say now: it is the way back. */
export const hasRow = (
  tabs: ContactTab[],
  current: ContactTab = 'chat'
): boolean =>
  current !== 'chat' || tabs.includes('session') || tabs.includes('guide')

/** Where a chat's call button stands, as on the iPhone: with the row it is the
 * soundwave in the message box, and the head has none. */
export type CallPlace = 'box' | 'head' | 'none'
export const callPlace = (callable: boolean, row: boolean): CallPlace =>
  !callable ? 'none' : row ? 'box' : 'head'

/** Where a chat's pictures, files and apps are found: with the row they are
 * its last tab, Artifacts, and the head's button with the four squares goes. */
export type MediaPlace = 'tab' | 'head'
export const mediaPlace = (row: boolean): MediaPlace => (row ? 'tab' : 'head')

/** The pages of what was sent in a chat, in the iPhone app's order
 * (AllMediaViewController): Gallery first, and the page it opens on, since
 * pictures are what people come for; Apps, seldom opened, at the right end. */
export const MEDIA_TABS = ['gallery', 'audio', 'files', 'webxdc_apps'] as const
export type MediaTabKey = (typeof MEDIA_TABS)[number]

/** The soundwave stands beside the microphone, and goes with it: Send takes
 * the place once there is something to send, the recorder while it records. */
export const showsWave = (
  place: CallPlace,
  box: { microphone: boolean; recording: boolean }
): boolean => place === 'box' && box.microphone && !box.recording

/** Command and a number, counted along the row; Control where there is no
 * Command. -> the place in the row, from 0, or null for any other key */
export function tabOfKey(
  key: {
    key: string
    meta: boolean
    control: boolean
    alt: boolean
    shift: boolean
  },
  isMac: boolean
): number | null {
  const held = isMac ? key.meta && !key.control : key.control && !key.meta
  if (!held || key.alt || key.shift || !/^[1-4]$/.test(key.key)) return null
  return Number(key.key) - 1
}

const SESSION_VIEW = 'session view'

/** Whether an app is a Session View, by the name in its manifest. An agent
 * names each one for its session: "Session view: Ada 13:05". */
export function isSessionView(appName: string): boolean {
  const name = appName.toLowerCase()
  if (!name.startsWith(SESSION_VIEW)) return false
  const rest = name.slice(SESSION_VIEW.length)
  return rest === '' || rest.startsWith(':')
}

/** The newest Session View among a chat's apps, which come oldest first.
 * Names are read from the newest back, and no further than needed. */
export async function newestSessionView(
  ids: number[],
  nameOf: (id: number) => Promise<string | null>
): Promise<number | null> {
  for (const id of ids.toReversed()) {
    const name = await nameOf(id)
    if (name !== null && isSessionView(name)) return id
  }
  return null
}
