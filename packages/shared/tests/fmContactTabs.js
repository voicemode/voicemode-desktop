//@ts-check
// fm: the same cases as the iPhone app's AgentMarkTests, ContactTabsTests and
// SessionViewXdcTests: the two must give one contact the same tabs.
import { describe, it } from 'mocha'
import { expect } from 'chai'
import {
  callPlace,
  contactTabs,
  hasBox,
  hasRow,
  isAgent,
  isSessionView,
  MEDIA_TABS,
  mediaPlace,
  newestSessionView,
  showsWave,
  tabFacts,
  tabOfKey,
} from '../ts-compiled-for-tests/contactTabs.js'

const person = {
  isMultiUser: false,
  isNeither: false,
  agent: false,
  hasGuide: false,
  hasSessionView: false,
  canSend: true,
}
const agent = { ...person, agent: true }
const group = { ...person, isMultiUser: true }
const everything = { ...agent, hasGuide: true, hasSessionView: true }
const ALL = ['chat', 'session', 'guide', 'artifacts']

describe('fm: who is an agent', () => {
  it('a bot, whatever its status', () => {
    expect(isAgent(true, '')).to.equal(true)
  })
  for (const status of [
    'Agent on VoiceMode',
    "  agent on voicemode. Ada, Theo's",
    '\nAGENT ON VOICEMODE\nsecond line',
  ]) {
    it(`by its status: ${JSON.stringify(status)}`, () => {
      expect(isAgent(false, status)).to.equal(true)
    })
  }
  for (const status of [
    '',
    'Hello',
    'Agent on VoiceModes',
    'Agent on VoiceMode2',
    'An Agent on VoiceMode',
    'Friend of an Agent on VoiceMode',
    'Agent on Voice Mode',
  ]) {
    it(`not by ${JSON.stringify(status)}`, () => {
      expect(isAgent(false, status)).to.equal(false)
    })
  }
})

describe('fm: the tabs of a chat', () => {
  it('an agent has all four, in the order of the row', () => {
    expect(contactTabs(agent)).to.deep.equal(ALL)
    expect(hasRow(contactTabs(agent))).to.equal(true)
  })
  it('a person has two, and so no row', () => {
    expect(contactTabs(person)).to.deep.equal(['chat', 'artifacts'])
    expect(hasRow(contactTabs(person))).to.equal(false)
  })
  it('a new guide needs a send, one already there does not', () => {
    const silent = { ...agent, canSend: false }
    expect(contactTabs(silent)).to.deep.equal(['chat', 'session', 'artifacts'])
    expect(contactTabs({ ...silent, hasGuide: true })).to.deep.equal(ALL)
  })
  it('a person whose chat holds a guide, or a Session View', () => {
    const guide = contactTabs({ ...person, hasGuide: true })
    expect(guide).to.deep.equal(['chat', 'guide', 'artifacts'])
    expect(hasRow(guide)).to.equal(true)
    const view = contactTabs({ ...person, hasSessionView: true })
    expect(view).to.deep.equal(['chat', 'session', 'artifacts'])
    expect(hasRow(view)).to.equal(true)
  })
  it('a group never has Session', () => {
    expect(contactTabs({ ...group, hasSessionView: true })).to.deep.equal([
      'chat',
      'artifacts',
    ])
    expect(contactTabs({ ...group, agent: true })).to.deep.equal([
      'chat',
      'guide',
      'artifacts',
    ])
  })
  it('Saved Messages, a channel or a request has two, whatever is in it', () => {
    expect(contactTabs({ ...everything, isNeither: true })).to.deep.equal([
      'chat',
      'artifacts',
    ])
  })
  it('the tab in front stays, in its place and once', () => {
    expect(contactTabs(person, 'guide')).to.deep.equal([
      'chat',
      'guide',
      'artifacts',
    ])
    expect(contactTabs(agent, 'guide')).to.deep.equal(ALL)
  })
  it('the row stays while another tab than Chat is in front', () => {
    // the facts can stop giving it: the agent's status, the guide deleted
    for (const facts of [person, group, { ...everything, isNeither: true }]) {
      for (const tab of /** @type {const} */ ([
        'session',
        'guide',
        'artifacts',
      ])) {
        const tabs = contactTabs(facts, tab)
        expect(hasRow(tabs, tab), tab).to.equal(true)
        expect(mediaPlace(hasRow(tabs, tab)), tab).to.equal('tab')
        expect(tabs[0], tab).to.equal('chat')
      }
      // back in Chat it is a person's chat again
      expect(hasRow(contactTabs(facts, 'chat'), 'chat')).to.equal(false)
    }
  })
  it('the message box stands in Chat and Session alone', () => {
    expect(ALL.filter(tab => hasBox(/** @type {any} */ (tab)))).to.deep.equal([
      'chat',
      'session',
    ])
  })
})

describe('fm: the one call button', () => {
  it('with the row it is the soundwave in the message box', () => {
    expect(callPlace(true, hasRow(contactTabs(agent)))).to.equal('box')
  })
  it('a chat with a person keeps the phone in its head', () => {
    expect(callPlace(true, hasRow(contactTabs(person)))).to.equal('head')
  })
  it('a chat nobody can call has neither', () => {
    expect(callPlace(false, true)).to.equal('none')
    expect(callPlace(false, false)).to.equal('none')
  })
  it('the soundwave stands with the microphone, and goes with it', () => {
    const empty = { microphone: true, recording: false }
    expect(showsWave('box', empty)).to.equal(true)
    // Send has the place
    expect(showsWave('box', { ...empty, microphone: false })).to.equal(false)
    expect(showsWave('box', { ...empty, recording: true })).to.equal(false)
    expect(showsWave('head', empty)).to.equal(false)
    expect(showsWave('none', empty)).to.equal(false)
  })
})

describe('fm: where what was sent is found', () => {
  it('with the row it is the last tab, and the four squares go', () => {
    const tabs = contactTabs(agent)
    expect(tabs.at(-1)).to.equal('artifacts')
    expect(mediaPlace(hasRow(tabs))).to.equal('tab')
  })
  it('a chat with a person keeps the four squares in its head', () => {
    expect(mediaPlace(hasRow(contactTabs(person)))).to.equal('head')
    expect(mediaPlace(hasRow(contactTabs(group)))).to.equal('head')
  })
  it('the message box does not stand in Artifacts', () => {
    expect(hasBox('artifacts')).to.equal(false)
  })
  it("its pages are in the iPhone's order, and Gallery is the first", () => {
    expect([...MEDIA_TABS]).to.deep.equal([
      'gallery',
      'audio',
      'files',
      'webxdc_apps',
    ])
  })
})

describe('fm: which app is a Session View', () => {
  for (const name of [
    'Session View',
    'session view',
    'Session view: Ada 13:05',
    'Session View:',
  ]) {
    it(`${name}`, () => expect(isSessionView(name)).to.equal(true))
  }
  for (const name of ['', 'Session', 'Session Viewer', 'My Session View']) {
    it(`not ${JSON.stringify(name)}`, () =>
      expect(isSessionView(name)).to.equal(false))
  }
  it('the newest, and no name is read past it', async () => {
    /** @type {Record<number, string | null>} */
    const names = { 4: 'Session View', 7: 'Session view: Ada', 9: 'Poll' }
    /** @type {number[]} */ const read = []
    const nameOf = async (/** @type {number} */ id) => {
      read.push(id)
      return names[id] ?? null
    }
    expect(await newestSessionView([4, 7, 9], nameOf)).to.equal(7)
    expect(read).to.deep.equal([9, 7])
    expect(await newestSessionView([9, 11], nameOf)).to.equal(null)
    expect(await newestSessionView([], nameOf)).to.equal(null)
  })
})

describe('fm: what core says of a chat', () => {
  const single = {
    chatType: 'Single',
    isContactRequest: false,
    isSelfTalk: false,
    isDeviceChat: false,
    canSend: true,
  }
  const none = { hasGuide: false, hasSessionView: false }
  const cora = { id: 12, isBot: false, status: 'Agent on VoiceMode' }
  const rex = { id: 11, isBot: false, status: 'Gone swimming' }
  const tabsOf = (chat, members, has = none) =>
    contactTabs(tabFacts({ ...single, ...chat }, members, has))

  it('a chat with an agent has them all', () => {
    expect(tabsOf({}, [cora])).to.deep.equal(ALL)
  })
  it('a chat with a person has no row', () => {
    expect(hasRow(tabsOf({}, [rex]))).to.equal(false)
  })
  it("a request earns none by its sender's words", () => {
    const has = { hasGuide: true, hasSessionView: true }
    expect(hasRow(tabsOf({ isContactRequest: true }, [cora], has))).to.equal(
      false
    )
  })
  it('my own status makes no agent of a chat', () => {
    expect(hasRow(tabsOf({}, [{ ...cora, id: 1 }, rex]))).to.equal(false)
  })
  it('a member core does not know is passed over', () => {
    expect(tabsOf({}, [undefined, cora])).to.deep.equal(ALL)
  })
  it('a group with an agent has a guide, and no session', () => {
    expect(tabsOf({ chatType: 'Group' }, [rex, cora])).to.deep.equal([
      'chat',
      'guide',
      'artifacts',
    ])
  })
  for (const chat of [
    { isSelfTalk: true },
    { isDeviceChat: true },
    { chatType: 'Mailinglist' },
    { chatType: 'InBroadcast' },
    { chatType: 'OutBroadcast' },
  ]) {
    it(`none for ${JSON.stringify(chat)}`, () => {
      expect(hasRow(tabsOf(chat, [cora]))).to.equal(false)
    })
  }
})

describe('fm: the keys of the row', () => {
  const key = {
    key: '2',
    meta: false,
    control: false,
    alt: false,
    shift: false,
  }
  const command = { ...key, meta: true }
  const control = { ...key, control: true }

  it('Command and a number on a Mac, Control elsewhere', () => {
    expect(tabOfKey(command, true)).to.equal(1)
    expect(tabOfKey(control, false)).to.equal(1)
    expect(tabOfKey(control, true)).to.equal(null)
    expect(tabOfKey(command, false)).to.equal(null)
  })
  it('a number alone is text, and other keys held make another command', () => {
    expect(tabOfKey(key, true)).to.equal(null)
    for (const more of ['alt', 'shift', 'control']) {
      expect(tabOfKey({ ...command, [more]: true }, true)).to.equal(null)
    }
  })
  it('counts from 1 to 4', () => {
    const places = ['0', '1', '4', '5', 'a'].map(k =>
      tabOfKey({ ...command, key: k }, true)
    )
    expect(places).to.deep.equal([null, 0, 3, null, null])
  })
})
