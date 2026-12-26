//@ts-check
// fm: the packages our build makes carry our name, icon and address, and the
// app shows our marks in the dock and the tray, never Delta's
import { describe, it, before, after } from 'mocha'
import { expect } from 'chai'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { supportAddress } from '../ts-compiled-for-tests/constants.js'
import { getDefaultState } from '../ts-compiled-for-tests/state.js'

const target = fileURLToPath(new URL('../../target-electron/', import.meta.url))
const images = fileURLToPath(new URL('../../../images/', import.meta.url))

/** The generator writes beside its folder, so it runs in a copy: a test never
 * changes the config a build is reading.
 * @param {string} dir @param {string} variant */
function config(dir, variant) {
  cpSync(join(target, 'build'), join(dir, 'build'), { recursive: true })
  cpSync(join(target, 'package.json'), join(dir, 'package.json'))
  const { FM_VARIANT: _, ...env } = process.env
  execFileSync(
    process.execPath,
    [join(dir, 'build/gen-electron-builder-config.js')],
    { env: variant ? { ...env, FM_VARIANT: variant } : env }
  )
  const text = readFileSync(join(dir, 'electron-builder.json5'), 'utf8')
  return JSON.parse(text.replace(/^\/\/.*$/gm, ''))
}

/** Each string in it, with its path.
 * @param {any} v @param {string} at @returns {string[]} */
const strings = (v, at = '') =>
  typeof v === 'string'
    ? [`${at}: ${v}`]
    : Object.entries(v ?? {}).flatMap(([k, x]) => strings(x, `${at}/${k}`))

describe('/shared/fmPackage', () => {
  /** @type {string} */ let dir
  /** @type {any} */ let ours
  /** @type {any} */ let theirs
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'fm-package-'))
    theirs = config(dir, '')
    ours = config(dir, '1')
  })
  after(() => rmSync(dir, { recursive: true, force: true }))

  it('no Mac or Linux package names Delta Chat', () => {
    // we make no Windows package; `files` names the core's npm packages
    const { win: _w, appx: _a, nsis: _n, portable: _p, ...rest } = ours
    const named = strings(rest).filter(
      s => /delta/i.test(s) && !/\/files\/\d+(\/|:)/.test(s)
    )
    expect(named).to.deep.equal([])
    // the same search finds Delta's names in Delta's own config
    expect(
      strings(theirs).filter(s => /^\/(linux|deb)\/.*delta/i.test(s)).length
    ).to.be.greaterThan(4)
  })
  it('the Linux launcher, window, package and icon are ours', () => {
    const { linux, deb, extraMetadata } = ours
    expect(linux.desktop.entry.Name).to.equal('VoiceMode')
    expect(deb.packageName).to.equal('voicemode-desktop')
    // a dock ties the window to its launcher only when these three agree
    expect(extraMetadata.name).to.equal(deb.packageName)
    expect(linux.desktop.entry.StartupWMClass).to.equal(deb.packageName)
    expect(extraMetadata.desktopName).to.equal(`${deb.packageName}.desktop`)
    expect(linux.category).to.equal('Network;InstantMessaging;Chat;')
    expect(linux.icon).to.match(/^build\/fm\//)
    expect(readFileSync(join(target, linux.icon)).length).to.be.greaterThan(9)
  })
  it('a deb says who made it, and where to write', () => {
    // without these electron-builder takes package.json's, which are Delta's
    const { author, homepage, description } = ours.extraMetadata
    expect(author).to.deep.equal({
      name: 'VoiceMode Pty Ltd',
      email: supportAddress,
    })
    expect(homepage).to.equal('https://voicemode.dev')
    expect(ours.linux.description).to.include(description)
  })
  it('a deb asks for a libasound2 with a version, which only the real one has', () => {
    expect(theirs.deb.depends).to.include('libasound2')
    expect(ours.deb.depends).to.not.include('libasound2')
    expect(ours.deb.depends).to.include('libasound2 (>= 1.0.17)')
    expect(ours.deb.depends.length).to.equal(theirs.deb.depends.length)
  })
  it('the version is our own, and above the 2.69.1-fm.N we gave out', () => {
    expect(ours.extraMetadata.version).to.match(/^[1-9]\d*\.\d+\.\d+$/)
    // macOS weighs CFBundleVersion and read our first ones as 2.69.1
    expect(ours.mac.bundleVersion).to.match(/^\d+$/)
    expect(Number(ours.mac.bundleVersion)).to.be.greaterThan(8)
    // dpkg weighs the epoch first, and they had none; the build comes last
    expect(ours.deb.fpm.join(' ')).to.include(
      `--epoch 1 --iteration ${ours.mac.bundleVersion}`
    )
    expect(theirs.mac.bundleVersion).to.equal(undefined)
  })
  it('the app says our version and build, and which Delta Chat it is made from', async () => {
    const { gatherBuildInfo } =
      await import('../../../bin/build/gather-version-info.js')
    const before = process.env.VERSION_INFO_GIT_REF
    process.env.VERSION_INFO_GIT_REF = 'test'
    const info = await gatherBuildInfo().finally(() => {
      if (before === undefined) delete process.env.VERSION_INFO_GIT_REF
      else process.env.VERSION_INFO_GIT_REF = before
    })
    const { version } = JSON.parse(
      readFileSync(join(target, 'package.json'), 'utf8')
    )
    expect(info.VERSION).to.equal(
      `${ours.extraMetadata.version} (${ours.mac.bundleVersion})`
    )
    expect(info.DELTA_VERSION).to.equal(version)
  })
  it("Delta's marks stay out of the package, and the page asks for none", () => {
    const marks = [
      ...readdirSync(images),
      ...readdirSync(join(images, 'tray')).map(f => `tray/${f}`),
    ].filter(f => /delta|tray-icon-mac/.test(f))
    expect(marks.length).to.be.greaterThan(7)
    for (const files of [ours.files, ours.mac.files, ours.linux.files]) {
      // the packer reads each run of patterns by itself: one that stands after
      // an object in the list has no '**/*' to take from, and keeps nothing out
      expect(files[0]).to.equal('**/*')
      const end = files.findIndex(
        (/** @type {unknown} */ f) => typeof f !== 'string'
      )
      const out = files
        .slice(0, end < 0 ? files.length : end)
        .filter((/** @type {string} */ f) => f.startsWith('!html-dist/images/'))
        .map((/** @type {string} */ f) => f.slice(18).split('*')[0])
      const kept = marks.filter(
        m => !out.some((/** @type {string} */ o) => m.startsWith(o))
      )
      expect(kept).to.deep.equal([])
    }
    expect(JSON.stringify(theirs)).not.to.include('!html-dist/images/')
    const page = new URL('../../frontend/static/main.html', import.meta.url)
    expect(readFileSync(page, 'utf8')).not.to.match(/images\/deltachat/)
  })
  it('without FM_VARIANT the config is still Delta Chat', () => {
    expect(theirs.linux.desktop.entry.Name).to.equal('Delta Chat')
    expect(theirs.deb.packageName).to.equal('deltachat-desktop')
    expect(theirs.linux.icon).to.equal('build/icon.icns')
  })
  it('macOS says what the microphone and the camera are for, calls first', () => {
    const { extendInfo } = ours.mac
    expect(extendInfo.NSMicrophoneUsageDescription).to.match(/^For calls/)
    expect(extendInfo.NSCameraUsageDescription).to.match(/^For video calls/)
    expect(extendInfo.NSLocalNetworkUsageDescription).to.match(/same network/)
  })
  it('the disk image has VoiceMode on the left and Applications on the right', () => {
    const fm = join(target, 'build/fm')
    const layout = readFileSync(join(fm, 'dmg.DS_Store'))
    // a record: the name in UTF-16, 'Iloc' 'blob', a length, then x and y
    const x = (/** @type {string} */ name) => {
      const text = Buffer.from(name, 'utf16le').swap16()
      const at = layout.indexOf(Buffer.concat([text, Buffer.from('Ilocblob')]))
      expect(at, name).to.be.greaterThan(0)
      return layout.readUInt32BE(at + text.length + 12)
    }
    expect(x('VoiceMode.app')).to.be.lessThan(x('Applications'))
    expect(readFileSync(join(fm, 'mac-release.sh'), 'utf8')).to.include(
      'cp "$HERE/dmg.DS_Store" "$W/image/.DS_Store"'
    )
  })
  it('Enter sends, until somebody turns it off', () => {
    expect(getDefaultState().enterKeySends).to.equal(true)
  })
  it("a signed Mac app lets no one else's code in", () => {
    const plist = readFileSync(join(target, ours.mac.entitlements), 'utf8')
    expect(ours.mac.entitlementsInherit).to.equal(ours.mac.entitlements)
    const keys = [...plist.matchAll(/<key>(.+?)<\/key>/g)].map(m => m[1])
    // no dyld variables, no libraries we did not sign: either would let a
    // program on the Mac use the microphone in our name
    expect(keys).to.have.members([
      'com.apple.security.cs.allow-jit',
      'com.apple.security.device.audio-input',
      'com.apple.security.device.camera',
    ])
  })
  it("the call window has no developer console, and its rules don't let one in", () => {
    const page = readFileSync(
      join(target, 'node_modules/@deltachat/calls-webapp/dist/index.html'),
      'utf8'
    )
    expect(page).to.include('getUserMedia').and.not.include('eruda')
    const src = readFileSync(join(target, 'src/windows/video-call.ts'), 'utf8')
    expect(src).to.include("script-src 'self' 'unsafe-inline';")
    expect(src).to.not.include('unsafe-eval')
  })
  it('the call page is the one that opens no camera in a voice call', () => {
    const page = readFileSync(
      join(target, 'node_modules/@deltachat/calls-webapp/dist/index.html'),
      'utf8'
    )
    // Delta Chat's own asks for { facingMode, ... } here, in every call; ours
    // asks for the camera only when the call is a video call
    const [first] = page.match(/getUserMedia\(\{video:.*?,audio:/) ?? []
    expect(first).to.match(/^getUserMedia\(\{video:\w+\|\|!\w+\?!1:\w+,audio:$/)
    // and lets go of it: patches/calls-webapp.sh
    expect(page).to.include('Failed to stop sending the camera')
    // and it opens the microphone again when that goes away in a call
    expect(page).to.include('Failed to open the microphone again')
  })
  it('the window and tray pictures the app asks for are there', () => {
    const src = ['application-constants.ts', 'tray.ts']
      .map(f => readFileSync(join(target, 'src', f), 'utf8'))
      .join('\n')
    const asked = [...src.matchAll(/'(voicemode[\w-]*\.png)'/g)].map(m => m[1])
    const there = [...readdirSync(images), ...readdirSync(join(images, 'tray'))]
    expect(asked).to.have.members([
      'voicemode.png', // the window's
      'voicemode.png', // the tray's
      'voicemode-unread.png',
      'voicemode-mac.png',
    ])
    expect(there).to.include.members(asked)
  })
  it("the Mac's menu bar picture is a template: grey and alpha only", () => {
    const png = readFileSync(join(images, 'tray/voicemode-mac.png'))
    expect(png[25]).to.equal(4) // PNG colour type: grey with alpha
  })
})
