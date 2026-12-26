//@ts-check
// fm: our build names itself VoiceMode, never Delta Chat, where the app names
// itself
import { describe, it } from 'mocha'
import { expect } from 'chai'
import { readFileSync, readdirSync } from 'node:fs'
import { appName } from '../ts-compiled-for-tests/constants.js'

const root = new URL('../../../', import.meta.url)
const locales = new URL('_locales/', root)

// These may name Delta Chat: the app never shows them.
const KEEP = [
  'donate_device_msg', // core's donation ask, put off for good (deviceMessages.ts)
  'stats_msg_body', // goes with statistics, which the desktop has no switch for
  'data_found_other_installation_message', // other installs are Delta's: skipped
]
// the name as the translations write it: spaced, joined, hyphened, alone, and
// in Kurdish, Persian, Luri, Burmese, Korean, Hebrew and Cyrillic letters;
// and their site
const NAME =
  /\bdelta\b|delta[ \u00a0-]?chat|دێڵتا ?چات|دلتا ?چت|ဒယ်လ်တာချတ်|델타 ?채팅|דלתא|дельта/i

// The strings the desktop can show: each key that stands in quotes in its code
const SOURCES = [
  'packages/frontend/src/',
  'packages/runtime/',
  'packages/shared/',
  'packages/target-electron/src/',
  'packages/target-electron/runtime-electron/',
]
const code = SOURCES.flatMap(dir =>
  readdirSync(new URL(dir, root), { recursive: true })
    .map(String)
    .filter(
      f =>
        /\.tsx?$/.test(f) &&
        !/node_modules|ts-compiled|translationKeyType/.test(f)
    )
    .map(f => readFileSync(new URL(dir + f, root), 'utf8'))
).join('\n')
const quoted = new Set(
  [...code.matchAll(/['"`]([a-z][A-Za-z0-9_]+)['"`]/g)].map(m => m[1])
)

/** @param {string} xml each string and plural: its key and its text */
const entries = xml =>
  [
    ...xml.matchAll(/<(string|plurals) name="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g),
  ].map(m => ({ key: m[2], text: m[3] }))

const files = readdirSync(locales).filter(f => f.endsWith('.xml'))
const read = (/** @type {string} */ f) =>
  readFileSync(new URL(f, locales), 'utf8')

describe('/shared/fmAppName', () => {
  it('appName is VoiceMode', () => {
    expect(appName).to.equal('VoiceMode')
  })
  it('reads every locale and the code', () => {
    expect(files.length).to.be.greaterThan(30)
    // 'ephemeral_messages_hint' is in a dialog, 'device_talk_explain' in
    // stockStrings.ts: a search that misses them proves nothing
    expect([...quoted]).to.include.members([
      'ephemeral_messages_hint',
      'device_talk_explain',
      'global_menu_help_about_desktop',
    ])
  })
  it('no string the desktop shows names Delta Chat, in any locale', () => {
    const bad = files.flatMap(f =>
      entries(read(f))
        .filter(e => quoted.has(e.key) && !KEEP.includes(e.key))
        .filter(e => NAME.test(e.text))
        .map(e => `${f}: ${e.key}`)
    )
    expect(bad).to.deep.equal([])
  })
  it('the About row and title give the whole name, in every locale', () => {
    const about = files.flatMap(f =>
      entries(read(f))
        .filter(e => e.key === 'global_menu_help_about_desktop')
        .map(e => `${f}: ${e.text}`)
    )
    expect(about.length).to.be.greaterThan(30)
    // one locale says "About" alone
    const named = about.filter(line => line.includes('VoiceMode'))
    expect(named.length).to.be.greaterThan(30)
    const short = named.filter(line => !line.includes('VoiceMode Desktop'))
    expect(short).to.deep.equal([])
  })
  it('the core crash box names no Delta Chat', () => {
    const src = readFileSync(
      new URL(
        '../../target-electron/src/deltachat/stdio_server.ts',
        import.meta.url
      ),
      'utf8'
    )
    expect(src).to.include('The chat core exited unexpectedly with code')
    expect(src).not.to.include('Delta Chat')
  })
  it('no error box names Delta Chat, or deltachat', () => {
    // each showErrorBox call, up to the line that closes it at its own indent
    const boxes = [
      ...code.matchAll(/^( *)dialog\.showErrorBox\([\s\S]*?^\1\)/gm),
    ].map(m => m[0])
    expect(boxes.length).to.equal(code.split('showErrorBox(').length - 1)
    expect(boxes.length).to.be.greaterThan(5)
    expect(boxes.filter(b => /delta ?chat/i.test(b))).to.deep.equal([])
  })
  it('the English autostart lines name VoiceMode', () => {
    const j = JSON.parse(read('_untranslated_en.json'))
    for (const k of [
      'pref_autostart_registered',
      'pref_autostart_not_registered',
    ]) {
      expect(j[k].message).to.match(/^VoiceMode /)
    }
  })
})
