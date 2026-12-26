// fm: an app of an agent's in a tab over the chat: the tag it runs in.
// These tags are not React's. One must stay in the page until its app has
// saved (closeWebxdcTab), and that is after the chat it belongs to was left
// and its components are gone. So each lies in a layer over the whole chat
// view and is laid over the place its tab leaves free.
import { runtime } from '@deltachat-desktop/runtime-interface'
import { getLogger } from '@deltachat-desktop/shared/logger'

const log = getLogger('appInTab')

/** loading: asked for · here · none: the chat has none · window: it was opened
 * in a window of its own · gone: it ended */
export type AppTabState = 'loading' | 'here' | 'none' | 'window' | 'gone'

/** the tags in the page, by account and message */
const here = new Map<string, AppInTab>()

/** Who hears Command and a number while an app in a tab has the keys */
export function onTabKey(heard: ((place: number) => void) | undefined) {
  runtime.onWebxdcTabKey = heard
}

/** A file is dragged over the window */
let fileOver = false

/** A file dragged over the window is for the message box, and no app in a tab
 * takes it: the tags let the pointer through to what lies under them. */
export function letFilesThrough(): () => void {
  const set = (over: boolean) => {
    if (over !== fileOver) {
      fileOver = over
      here.forEach(app => app.lay())
    }
  }
  // A drag says every 350 ms or sooner that it goes on. Its end has no event
  // when it leaves the window, and the pointer may move while it lasts: so the
  // first move after a silence says that it is over.
  let lastHeard = 0
  const goesOn = () => {
    lastHeard = performance.now()
    set(true)
  }
  const onDrag = (ev: DragEvent) => {
    if (ev.dataTransfer?.types.includes('Files')) {
      goesOn()
    }
  }
  const onDrop = () => set(false)
  const onPointerMove = () => {
    if (fileOver && performance.now() - lastHeard > 1000) {
      set(false)
    }
  }
  window.addEventListener('dragenter', onDrag, true)
  window.addEventListener('dragover', onDrag, true)
  window.addEventListener('drop', onDrop, true)
  window.addEventListener('pointermove', onPointerMove, true)
  // it came into the window over the app itself, and our page hears nothing
  runtime.onWebxdcTabFileOver = goesOn
  return () => {
    window.removeEventListener('dragenter', onDrag, true)
    window.removeEventListener('dragover', onDrag, true)
    window.removeEventListener('drop', onDrop, true)
    window.removeEventListener('pointermove', onPointerMove, true)
    runtime.onWebxdcTabFileOver = undefined
    set(false)
  }
}

export class AppInTab {
  private tag: HTMLElement | null = null
  private msgId = 0
  private left = false
  private place: DOMRect | null = null

  constructor(
    private layer: HTMLElement,
    private accountId: number,
    chatId: number,
    tab: 'session' | 'guide',
    private onState: (state: AppTabState) => void
  ) {
    runtime.onWebxdcTabEnded = (accountId, msgId, why) =>
      here.get(`${accountId}.${msgId}`)?.ended(why)
    onState('loading')
    runtime.openWebxdcTab(accountId, chatId, tab).then(
      opened => this.begin(opened),
      err => {
        log.error('an app in a tab was not opened', err)
        this.say('gone')
      }
    )
  }

  private say(state: AppTabState) {
    if (!this.left) {
      this.onState(state)
    }
  }

  private begin(opened: { msgId: number; ticket: string } | null) {
    if (this.left) {
      // its ticket goes unused, and ends by itself
      return
    }
    if (opened === null) {
      this.say('none')
      return
    }
    this.msgId = opened.msgId
    here.get(this.key())?.ended('gone')
    here.set(this.key(), this)
    const tag = document.createElement('webview')
    // both before it is in the page: the main process judges it at that moment
    tag.setAttribute('partition', opened.ticket)
    tag.setAttribute('src', 'about:blank')
    this.tag = tag
    this.lay()
    this.layer.append(tag)
    this.say('here')
  }

  private key = () => `${this.accountId}.${this.msgId}`

  lay() {
    if (!this.tag) {
      return
    }
    // hidden, never `display: none`: the app must run on, and a tag that is
    // not laid out is not loaded
    const style = this.tag.style
    style.position = 'absolute'
    style.visibility = this.place ? 'visible' : 'hidden'
    style.pointerEvents = this.place && !fileOver ? 'auto' : 'none'
    if (this.place) {
      const layer = this.layer.getBoundingClientRect()
      style.left = `${this.place.left - layer.left}px`
      style.top = `${this.place.top - layer.top}px`
      style.width = `${this.place.width}px`
      style.height = `${this.place.height}px`
    }
  }

  /** Lays it over PLACE; null hides it, and it runs on */
  show(place: DOMRect | null) {
    this.place = place
    this.lay()
    if (!place) {
      // hidden, it would keep the keys until something else takes them
      this.tag?.blur()
    }
  }

  /** The main process says it ended */
  private ended(why: 'window' | 'gone') {
    this.forget()
    this.tag?.remove()
    this.tag = null
    this.say(why)
  }

  private forget() {
    if (here.get(this.key()) === this) {
      here.delete(this.key())
    }
  }

  /** The tab is left for good: the app saves first, unseen */
  async leave() {
    if (this.left) {
      return
    }
    this.show(null)
    this.left = true
    const tag = this.tag
    if (!tag) {
      return
    }
    this.forget()
    await runtime
      .closeWebxdcTab(this.accountId, this.msgId)
      .catch(err => log.error('an app in a tab was not closed', err))
    tag.remove()
  }
}
