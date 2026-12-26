//@ts-check
// fm: an invite at our address reaches the core at Delta's, and nothing else
// is changed on the way
import { describe, it } from 'mocha'
import { expect } from 'chai'
import { readFileSync } from 'node:fs'
import {
  fmInviteScheme,
  toCoreInvite,
  toSharedInvite,
} from '../ts-compiled-for-tests/fmInvite.js'
import { isInviteLink, isInviteUri } from '../ts-compiled-for-tests/util.js'

const DATA = 'ABCDEF0123&v=3&i=x1&s=y2&a=a%40b.de&n=Al%20%23%20Bo'
const CORE = `https://i.delta.chat/#${DATA}`
const read = (/** @type {string} */ f) =>
  readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')

describe('/shared/fmInvite', () => {
  it('our link, and our page button, become what the core reads', () => {
    for (const link of [
      `https://i.voicemode.dev/#${DATA}`,
      `https://i.voicemode.dev#${DATA}`,
      `HTTPS://I.VoiceMode.dev/#${DATA}`,
      `https://i.voicemode.dev/%23${DATA}`,
      `${fmInviteScheme}://invite#${DATA}`,
      `${fmInviteScheme}://invite/#${DATA}`,
    ]) {
      expect(toCoreInvite(link), link).to.equal(CORE)
      expect(isInviteLink(link), link).to.equal(true)
      expect(isInviteUri(link), link).to.equal(true)
    }
  })
  it('anything else goes through as it is, and is no invite', () => {
    for (const text of [
      'https://i.voicemode.dev/',
      `https://i.voicemode.dev.example.org/#${DATA}`,
      `https://example.org/?u=https://i.voicemode.dev/#${DATA}`,
      `https://i-voicemode.dev/#${DATA}`,
      `${fmInviteScheme}://chat?id=1`,
      'mailto:a@b.de',
      'hello: world',
    ]) {
      expect(toCoreInvite(text), text).to.equal(text)
      expect(isInviteLink(text), text).to.equal(false)
    }
    expect(toCoreInvite(CORE)).to.equal(CORE)
  })
  it('what a person shares is at our address, and comes back', () => {
    expect(toSharedInvite(CORE)).to.equal(`https://i.voicemode.dev/#${DATA}`)
    expect(toSharedInvite(CORE, false)).to.equal(CORE)
    const ours = toSharedInvite(CORE, true)
    expect(ours).to.equal(`https://i.voicemode.dev/#${DATA}`)
    expect(toCoreInvite(ours)).to.equal(CORE)
    // a server's own code is no invite
    expect(toSharedInvite('DCACCOUNT:x', true)).to.equal('DCACCOUNT:x')
  })
  it('each door to the core, and the one way out, goes through it', () => {
    const doors = {
      'frontend/src/hooks/useProcessQr.ts': 'toCoreInvite(scanned)',
      'frontend/src/hooks/useQrSearchResult.ts': 'toCoreInvite(queryStr',
      'frontend/src/components/dialogs/QrCode.tsx':
        'const shared = toSharedInvite(qrCode)',
    }
    for (const [file, call] of Object.entries(doors)) {
      expect(read(file), file).to.include(call)
    }
  })
  it('the copied link and the picture are one and the same', () => {
    const dialog = read('frontend/src/components/dialogs/QrCode.tsx')
    expect(dialog).to.include('content: shared,')
    expect(dialog).to.match(/\.createQrSvg\(shared\)/)
    // the core's card goes out as it is only when its link is the one we share,
    // and no code of an earlier link is shown
    expect(dialog).to.match(
      /if \(shared === qrCode \|\| !coreSVG\) return coreSVG\s+if \(drawn\?\.link !== shared\) return undefined\s+return cardWithCode\(coreSVG, drawn\.svg\) \?\? drawn\.svg/
    )
  })
  it('no screen sends a person to Delta for money or a server', () => {
    for (const file of [
      'shared/constants.ts',
      'frontend/src/components/Settings/Settings.tsx',
      'frontend/src/components/screens/WelcomeScreen/UseOtherServerDialog.tsx',
    ]) {
      expect(read(file), file).not.to.match(/delta\.chat|chatmail\.at|donat/i)
    }
  })
  it('the app registers the scheme its page opens, and no other', () => {
    const variant = read('target-electron/build/fm-variant.js')
    expect(variant).to.include(`FM_SCHEME = '${fmInviteScheme}'`)
    expect(variant).to.include('schemes: [FM_SCHEME]')
    expect(variant).not.to.match(/schemes: \[[^\]]*(openpgp|dcaccount|mailto)/i)
  })
})
