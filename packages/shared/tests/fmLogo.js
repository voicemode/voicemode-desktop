//@ts-check
// fm: no logo of Delta Chat's in a picture the core makes for us, and no
// message of theirs sent as ours
import { describe, it } from 'mocha'
import { expect } from 'chai'
import { readFileSync } from 'node:fs'
import {
  cardWithCode,
  coreWelcomeImage,
  withoutLogo,
} from '../ts-compiled-for-tests/fmLogo.js'

const read = (/** @type {string} */ f) =>
  readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')

// the core's create_qr_svg, its paths cut short
const CODE = `<svg  xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" xmlns:xlink="http://www.w3.org/1999/xlink" >
<rect  x="0" y="0" width="512" height="512" style="fill:#ffffff" />
<g  transform="translate(48,48)" >
<path  style="fill:#000000" d="M0,0h1v1h-1z" transform="scale(8.489796)" />
</g>
`
const LOGO = `<g  transform="translate(208,208) scale(2)" ><path
   style="fill:#ffffff" d="m 24,1 z" />
<g
    style="fill:#ffffff"
    transform="scale(1.1342891,0.88160947)"><path d="m 21,23 z" /></g>
</g>
`

// the core's card for an invite, its path and its picture cut short; its last
// group holds "get.delta.chat" and the logo
const CARD = `<svg  xmlns="http://www.w3.org/2000/svg" viewBox="0 0 515 630" xmlns:xlink="http://www.w3.org/1999/xlink" >
<rect  x="2" y="2" rx="40" stroke="#c6c6c6" stroke-width="2" width="511" height="626" style="fill:#f2f2f2" />
<g  transform="translate(57.5,75)" >
<path  style="fill:#000000" d="M9,9h1v1h-1z" transform="scale(7.017544)" />
</g>
<text  y="515" x="257.5" text-anchor="middle" > Scan to chat with Ana</text>
<circle  cx="257.5" cy="275" r="47.2" style="fill:#1b4fe3" />
`
const FOOT = `<g  transform="translate(158.5,567)" > &lt;text&gt;get.delta.chat&lt;/text&gt;
</g>
`

describe('/shared/fmLogo', () => {
  it('a code loses the logo and nothing else', () => {
    expect(withoutLogo(`${CODE}${LOGO}</svg>`)).to.equal(`${CODE}</svg>`)
    expect(withoutLogo(`${CODE}</svg>`)).to.equal(`${CODE}</svg>`)
  })
  it('every code the core draws for us goes through it', () => {
    const dialog = read(
      'frontend/src/components/dialogs/SetupMultiDevice/SendBackupDialog.tsx'
    )
    expect(dialog.match(/createQrSvg\(/g)).to.have.length(1)
    expect(dialog).to.match(
      /withoutLogo\(\s*await BackendRemote\.rpc\.createQrSvg\(/
    )
    const invite = read('frontend/src/components/dialogs/QrCode.tsx')
    expect(invite.match(/createQrSvg\(/g)).to.have.length(1)
    expect(invite).to.match(
      /createQrSvg\(shared\)\s*\.then\(svg => .*withoutLogo\(svg\)/
    )
  })
  it("the card keeps its name and picture, and holds our link's code", () => {
    // under a name of three lines the last group stands at 577
    for (const [foot, code] of [
      [FOOT, `${CODE}${LOGO}</svg>`],
      [FOOT.replace('567', '577'), `${CODE}</svg>`],
    ]) {
      const card = cardWithCode(`${CARD}${foot}</svg>`, code) ?? ''
      // 49 squares: 416 / 49 in the code alone, 400 / 49 in the card
      const [, path, scale] =
        card.match(/ d="([^"]+)" transform="scale\(([\d.]+)\)"/) ?? []
      expect(path).to.equal('M0,0h1v1h-1z')
      expect(Number(scale)).to.be.closeTo(400 / 49, 0.0001)
      expect(card).to.not.match(/M9,9|delta/i)
      // nothing else of the card has changed
      const same = CARD.replace(/<path[^>]*>/, '')
      expect(card.replace(/<path[^>]*>/, '')).to.equal(`${same}</svg>`)
    }
  })
  it('a card or a code drawn otherwise gives none', () => {
    expect(cardWithCode(`${CARD}</svg>`, '<svg></svg>')).to.equal(undefined)
    expect(cardWithCode('<svg></svg>', `${CODE}</svg>`)).to.equal(undefined)
  })
  it('a new profile is told the photograph was sent', () => {
    expect(coreWelcomeImage).to.equal('core-welcome-image')
    expect(read('frontend/src/deviceMessages.ts')).to.match(
      /addDeviceMessage\(\s*accountId,\s*coreWelcomeImage,\s*null\s*\)/
    )
  })
  it("no message of Delta Chat's is sent as ours, in any profile", () => {
    const code = read('frontend/src/deviceMessages.ts')
    const calls = code.match(/addDeviceMessage\([^)]*\)/g)
    expect(calls).to.have.length(2)
    // null is "told already": the label is kept and nothing is shown
    for (const call of calls) expect(call).to.match(/,\s*null\s*\)$/)
    expect(code).to.include("'changelog-version-2.62.0'")
    expect(code).to.not.match(/tx\(|static_translate|skip/)
  })
})
