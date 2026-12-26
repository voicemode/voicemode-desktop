//@ts-check
// fm: the card above a new profile's chats: whose invite it takes, which card
// it is, and that nothing of it runs before the press
import { describe, it } from 'mocha'
import { expect } from 'chai'
import { readFileSync } from 'node:fs'
import {
  firstFriendCard,
  firstFriendInvite,
  firstFriendName,
  lateAgentName,
  pickFirstFriendInvite,
} from '../ts-compiled-for-tests/fmFirstFriend.js'

const KEY = '5AE7D60D2C1449E5D9A006C216AB643FBCF80883'
const CODES = 'v=3&i=new1&s=new2&a=x1%40chat.voicemode.dev&n=Demo'
const read = (/** @type {string} */ f) =>
  readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8')
const answer = (/** @type {unknown} */ invite) => JSON.stringify({ invite })

describe('/shared/fmFirstFriend', () => {
  it("takes today's invite, in either of the core's two ways to write one", () => {
    for (const invite of [
      `OPENPGP4FPR:${KEY}#${CODES}`,
      `https://i.delta.chat/#${KEY}&${CODES}`,
      `https://i.delta.chat/#${KEY.toLowerCase()}&${CODES}`,
    ]) {
      expect(pickFirstFriendInvite(answer(invite)), invite).to.equal(invite)
    }
  })
  it('takes no invite to another key, and none that is no invite', () => {
    const other = KEY.replace('5AE7', '5AE8')
    for (const text of [
      null,
      '',
      '<!doctype html><title>404</title>',
      'null',
      '[]',
      '{}',
      answer(null),
      answer({}),
      answer(''),
      answer(`OPENPGP4FPR:${other}#${CODES}`),
      answer(`https://i.delta.chat/#${other}&${CODES}`),
      answer(`https://i.delta.chat/#${other}&${CODES}&k=${KEY}`),
      answer(`https://example.org/#${KEY}&${CODES}`),
      answer(`https://i.delta.chat/#${KEY}&${CODES}\nhttps://example.org`),
      // a group's or a channel's, and one with a code missing
      answer(`https://i.delta.chat/#${KEY}&${CODES}&x=1&g=Group`),
      answer(`https://i.delta.chat/#${KEY}&${CODES}&x=1&b=Channel`),
      answer(`https://i.delta.chat/#${KEY}&${CODES.replace('s=new2&', '')}`),
      answer(`OPENPGP4FPR:${KEY}#`),
    ]) {
      expect(pickFirstFriendInvite(text), String(text)).to.equal(
        firstFriendInvite
      )
    }
  })
  it('is made with an invite it would take, to the name on the card', () => {
    const [, codes] = firstFriendInvite.split(`#${KEY}&`)
    const changed = firstFriendInvite.replace(/&i=[^&]+/, '&i=another')
    expect(changed).not.to.equal(firstFriendInvite)
    expect(pickFirstFriendInvite(answer(changed))).to.equal(changed)
    expect(new URLSearchParams(codes).get('n')).to.equal(firstFriendName)
  })
  it('the Operator first where one can run, and Polly elsewhere', () => {
    // when Polly goes first, `firstCard` and this line change together
    expect(firstFriendCard('new', true)).to.equal('operator')
    expect(firstFriendCard('new', true, 'polly')).to.equal('call')
    for (const first of /** @type {const} */ (['operator', 'polly'])) {
      expect(firstFriendCard('new', false, first)).to.equal('call')
      expect(firstFriendCard('called', true, first)).to.equal('own')
      expect(firstFriendCard('called', false, first)).to.equal(null)
      expect(firstFriendCard('installed', true, first)).to.equal('installed')
      expect(firstFriendCard('installed', false, first)).to.equal(null)
      expect(firstFriendCard('late:Ada', true, first)).to.equal('late')
      expect(firstFriendCard('late:Ada', false, first)).to.equal(null)
      for (const able of [true, false]) {
        expect(firstFriendCard(null, able, first)).to.equal(null)
        expect(firstFriendCard('other', able, first)).to.equal(null)
      }
    }
    expect(lateAgentName('late:Ada: L')).to.equal('Ada: L')
  })
  it('a profile made here gets it, and one with an agent loses it', () => {
    const src = 'packages/frontend/src/'
    expect(read(`${src}hooks/useInstantOnboarding.ts`)).to.include(
      "await keepFirstFriend(accountId, 'new')"
    )
    expect(read(`${src}components/dialogs/SetUpAgent/ConnectAgent.tsx`))
      .to.include('await keepFirstFriend(accountId, null)')
      .and.include('await keepFirstFriend(accountId, `late:$')
  })
  it("the profile's other devices hear whom it met, once they have met", () => {
    const src = 'packages/frontend/src/'
    const friend = read(`${src}backend/firstFriend.ts`)
    expect(friend).to.match(/\.acceptChat\(accountId, chatId\)\s+\.catch\(/)
    expect(friend).to.match(
      /canSend\) return null\s+await acceptOnOtherDevices\(accountId, chatId\)\s+return chatId/
    )
    expect(
      read(`${src}components/dialogs/SetUpAgent/ConnectAgent.tsx`)
    ).to.match(
      /state === 'write'\) \{[^}]*await acceptOnOtherDevices\(accountId, chatId\)/
    )
  })
  it('nothing goes out but by the press', () => {
    const card = read('packages/frontend/src/components/FirstFriend/Polly.tsx')
    // the one way out, and the one place that takes it
    expect(card.match(/joinFirstFriend\(/g)).to.have.length(1)
    expect(card.match(/onCall\b/g)).to.have.length(2)
    expect(card).to.include('onClick={onCall}')
    expect(card).to.match(/const onCall = async \(\) => \{[^]*?joinFirstFriend/)
  })
  it('the name stands in one place, never in the words', () => {
    /** @type {Record<string, { message: string }>} */
    const words = JSON.parse(read('_locales/_untranslated_en.json'))
    const ours = Object.keys(words).filter(k => k.startsWith('first_friend_'))
    expect(ours).to.have.length(11)
    for (const key of ours) {
      expect(words[key].message, key).not.to.include(firstFriendName)
    }
  })
})
