//@ts-check
// fm: who may put an app in a tab of the main window, and with which rights.
// The guard is the electron package's own file; it takes plain values, so it
// is tried here with no Electron. Each refused call stands beside the same
// call with that one thing put right, which passes.
import { describe, it, before } from 'mocha'
import { expect } from 'chai'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { transform } from 'esbuild'

const source = fileURLToPath(
  new URL('../../target-electron/src/deltachat/webxdc-tab.ts', import.meta.url)
)
const APP = 'webxdc://1.23.webxdc'

describe('fm: an app in a tab of the main window', () => {
  /** @type {any} */ let tab
  before(async () => {
    const { code } = await transform(readFileSync(source, 'utf8'), {
      loader: 'ts',
      format: 'esm',
    })
    const base64 = Buffer.from(code).toString('base64')
    tab = await import(`data:text/javascript;base64,${base64}`)
  })

  /** @type {any[]} */ const arrived = []
  const ticket = (preferences = {}) =>
    tab.giveTicket({
      appURL: APP,
      preferences: { sandbox: true, partition: 'persist:ours', ...preferences },
      arrived: (/** @type {any} */ contents) => arrived.push(contents),
      attached: () => {},
    })
  /** what Electron hands over for a tag with this ticket
   * @param {string} partition */
  const params = partition => ({ instanceId: 7, src: 'about:blank', partition })

  describe('the tag is refused', () => {
    it('with no ticket, or one nobody gave', () => {
      expect(tab.mayAttach(true, {}, { src: 'about:blank' })).to.equal(false)
      expect(tab.mayAttach(true, {}, params('ticket-1'))).to.equal(false)
      expect(tab.mayAttach(true, {}, params(ticket()))).to.equal(true)
    })
    it('with a ticket that was used', () => {
      const id = ticket()
      expect(tab.mayAttach(true, {}, params(id))).to.equal(true)
      expect(tab.mayAttach(true, {}, params(id))).to.equal(false)
    })
    it('to every window but the main one', () => {
      const id = ticket()
      expect(tab.mayAttach(false, {}, params(id))).to.equal(false)
      expect(tab.mayAttach(true, {}, params(id))).to.equal(true)
    })
    it("when the page names an address for it, the app's own too", () => {
      const id = ticket()
      for (const src of ['https://example.org/', APP, '', undefined]) {
        const asked = { ...params(id), src }
        expect(tab.mayAttach(true, {}, asked), src).to.equal(false)
      }
      expect(tab.mayAttach(true, {}, params(id))).to.equal(true)
    })
  })

  describe("the tag gets our rights and none of the page's", () => {
    it('no preference of the page survives', () => {
      const preferences = {
        nodeIntegration: true,
        contextIsolation: false,
        webSecurity: false,
        sandbox: false,
        preload: '/tmp/theirs.js',
        partition: 'persist:theirs',
        disablePopups: false,
        disableDialogs: false,
      }
      tab.mayAttach(true, preferences, params(ticket()))
      expect(preferences).to.deep.equal({
        sandbox: true,
        partition: 'persist:ours',
        disablePopups: true,
        disableDialogs: true,
      })
    })
    it('no ticket can let popups or dialogs in', () => {
      const preferences = {}
      const id = ticket({ disablePopups: false, disableDialogs: false })
      tab.mayAttach(true, preferences, params(id))
      expect(preferences).to.include({
        disablePopups: true,
        disableDialogs: true,
      })
    })
    it("the page's parameters go, but for the two Electron needs", () => {
      const asked = {
        ...params(ticket()),
        preload: 'file:///tmp/theirs.js',
        nodeintegration: true,
        allowpopups: true,
        httpreferrer: 'https://example.org/',
      }
      tab.mayAttach(true, {}, asked)
      expect(asked).to.deep.equal({ instanceId: 7, src: 'about:blank' })
    })
  })

  describe("which address is the app's", () => {
    for (const url of ['about:blank', APP, `${APP}/`, `${APP}/index.html#a`]) {
      it(url, () => expect(tab.isOfApp(url, APP)).to.equal(true))
    }
    for (const url of [
      `${APP}.example.org/`, // a longer host
      `${APP}@example.org/`, // the app's as a user name
      `${APP}:80/`,
      'webxdc://1.234.webxdc/', // another message
      'webxdc://2.23.webxdc/', // another account
      'https://1.23.webxdc/',
      `https://example.org/${APP}/`,
      'about:blank.example.org',
      '',
    ]) {
      it(`not ${url || 'an empty one'}`, () =>
        expect(tab.isOfApp(url, APP)).to.equal(false))
    }
  })

  describe('what became of the tag', () => {
    class Contents extends EventEmitter {
      closed = 0
      constructor(type = 'webview') {
        super()
        this.type = type
      }
      getType = () => this.type
      isDestroyed = () => this.closed > 0
      close = () => void this.closed++
    }
    /** a tag that was let in */
    const guest = () => {
      tab.mayAttach(true, {}, params(ticket()))
      const contents = new Contents()
      tab.contentsCreated(contents)
      return contents
    }
    const soon = () => new Promise(resolve => setImmediate(resolve))
    const start = { isMainFrame: true, isSameDocument: false, initiator: null }

    it('one that was let in stays, and its app hears of it', () => {
      const contents = guest()
      expect(contents.closed).to.equal(0)
      expect(arrived.at(-1)).to.equal(contents)
    })
    it('one that nobody asked about is closed', () => {
      guest()
      const contents = new Contents()
      tab.contentsCreated(contents)
      expect(contents.closed).to.equal(1)
      expect(arrived).to.not.include(contents)
    })
    it('a refused one gets nothing of a ticket before it', () => {
      tab.mayAttach(true, {}, params(ticket())) // and its tag never came
      tab.mayAttach(false, {}, params(ticket()))
      const contents = new Contents()
      tab.contentsCreated(contents)
      expect(contents.closed).to.equal(1)
      expect(arrived).to.not.include(contents)
    })
    it("a window is none of this file's", () => {
      const contents = new Contents('window')
      tab.contentsCreated(contents)
      expect(contents.closed).to.equal(0)
      expect(contents.eventNames()).to.deep.equal([])
    })
    it('sent elsewhere by the page it ends, and not at once', async () => {
      const contents = guest()
      const url = 'https://example.org/'
      contents.emit('did-start-navigation', { ...start, url })
      // at once ends the whole app: Chromium is in the middle of it
      expect(contents.closed).to.equal(0)
      await soon()
      expect(contents.closed).to.equal(1)
    })
    it('sent to its own app, or by a link in the app, it stays', async () => {
      const contents = guest()
      contents.emit('did-start-navigation', { ...start, url: `${APP}/a.html` })
      contents.emit('did-start-navigation', {
        ...start,
        url: 'https://example.org/',
        initiator: {}, // the app: will-navigate asks the person
      })
      await soon()
      expect(contents.closed).to.equal(0)
    })
    it('come out elsewhere all the same, it ends', async () => {
      const contents = guest()
      contents.emit('did-navigate', {}, 'https://example.org/')
      await soon()
      expect(contents.closed).to.equal(1)
    })
  })
})
