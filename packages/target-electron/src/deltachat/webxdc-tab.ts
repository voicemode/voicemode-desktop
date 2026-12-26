// fm: an app in a tab of the main window. Electron's <webview> tag is part of
// the page, so a dialog or a menu of ours lies over it. The tag is refused to
// everybody but the main window, and to that one without a ticket: the main
// process makes it for one message, for one use, and writes every preference
// itself. The page gives nothing but the ticket. See docs/WEBXDC.md.
import type { WebContents, WebPreferences } from 'electron'

/** How long a page may take to put the tag in place */
const TICKET_MS = 10_000
/** How long an app may take to save before it is taken away */
const GOODBYE_MS = 1_500

export type Ticket = {
  /** webxdc://ACCOUNT.MESSAGE.webxdc */
  appURL: string
  preferences: WebPreferences
  /** The tag's contents exist and have loaded nothing: the handlers go on now */
  arrived: (contents: WebContents) => void
  /** The tag is in the page: the app can be loaded now */
  attached: (contents: WebContents) => void
}

const tickets = new Map<string, Ticket>()
/** set between will-attach-webview and the creation of the tag's contents,
 * which follow each other with nothing in between */
let arriving: Ticket | null = null
const guests = new WeakMap<WebContents, Ticket>()

/** -> the word the page writes into the tag's `partition` */
export function giveTicket(ticket: Ticket): string {
  const id = `ticket-${crypto.randomUUID()}`
  tickets.set(id, ticket)
  setTimeout(() => tickets.delete(id), TICKET_MS).unref()
  return id
}

/** For `will-attach-webview`. -> whether the tag may be; then PREFERENCES
 * holds ours and nothing of the page's, and so does PARAMS. */
export function mayAttach(
  isMainWindow: boolean,
  preferences: Record<string, any>,
  params: Record<string, any>
): boolean {
  arriving = null
  const id = String(params.partition)
  const ticket = tickets.get(id)
  if (!isMainWindow || !ticket || params.src !== 'about:blank') {
    return false
  }
  tickets.delete(id)
  for (const key of Object.keys(preferences)) {
    delete preferences[key]
  }
  // no dialog either: alert() and confirm() of an app in a tab hang on our own
  // window, read as VoiceMode's words and take the keys from the message box
  Object.assign(preferences, ticket.preferences, {
    disablePopups: true,
    disableDialogs: true,
  })
  for (const key of Object.keys(params)) {
    // what Electron needs to find the tag again
    if (key !== 'instanceId' && key !== 'src') {
      delete params[key]
    }
  }
  arriving = ticket
  return true
}

/** For `web-contents-created` */
export function contentsCreated(contents: WebContents) {
  if (contents.getType() !== 'webview') {
    return
  }
  const ticket = arriving
  arriving = null
  if (!ticket) {
    // cannot be: every tag goes by mayAttach
    contents.close()
    return
  }
  guests.set(contents, ticket)
  // The page of the main window can give its tag another address, and no
  // will-navigate comes for that. Whatever is not this app ends the tab.
  // A link in the app itself has the app for its initiator, and comes to
  // will-navigate a moment later: there the person is asked.
  const endIfElsewhere = (url: string) => {
    if (!isOfApp(url, ticket.appURL)) {
      // not at once: Chromium ends the whole app when a page is destroyed in
      // the middle of its own navigation
      setImmediate(() => !contents.isDestroyed() && contents.close())
    }
  }
  contents.on('did-start-navigation', details => {
    if (
      details.isMainFrame &&
      !details.isSameDocument &&
      details.initiator == null
    ) {
      endIfElsewhere(details.url)
    }
  })
  contents.on('did-navigate', (_event, url) => endIfElsewhere(url))
  // An app may ask to stay when it is left. In a window we ask the person;
  // a tab is left a hundred times a day.
  contents.on('will-prevent-unload', ev => ev.preventDefault())
  ticket.arrived(contents)
}

/** For `did-attach-webview` */
export function guestAttached(contents: WebContents) {
  guests.get(contents)?.attached(contents)
}

export const isOfApp = (url: string, appURL: string): boolean =>
  url === 'about:blank' || url === appURL || url.startsWith(appURL + '/')

/** Lets an app save before it goes: it sees its page being left. */
export async function goodbye(contents: WebContents): Promise<void> {
  if (contents.isDestroyed()) {
    return
  }
  await Promise.race([
    contents.loadURL('about:blank').catch(() => {}),
    new Promise(resolve => setTimeout(resolve, GOODBYE_MS)),
  ])
}
