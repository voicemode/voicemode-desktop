//@ts-check
// fm: no logo of Delta Chat's in a picture the core makes for us
import { describe, it } from 'mocha'
import { expect } from 'chai'
import { readFileSync } from 'node:fs'
import {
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
  it('a new profile is told the photograph was sent', () => {
    expect(coreWelcomeImage).to.equal('core-welcome-image')
    expect(read('frontend/src/deviceMessages.ts')).to.match(
      /addDeviceMessage\(\s*accountId,\s*coreWelcomeImage,\s*null\s*\)/
    )
  })
})
