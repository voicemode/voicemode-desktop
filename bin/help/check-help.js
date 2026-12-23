// fm: VoiceMode's help is our own page. Check it: exit 0 when every check holds.
//
//   node bin/help/check-help.js [REPO]
//
// - static/help holds one file, en/help.html: windows/help.ts falls back to it
//   from any language, and no Delta Chat help ships.
// - "Delta Chat" appears once, in the credit "based on Delta Chat".
// - Every anchor the app opens Help at has an id in the page, and so do the
//   sections we promise: backup and a second device.
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo =
  process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '../..')
const helpDir = join(repo, 'static/help')
const src = join(repo, 'packages/frontend/src')
const bad = []

const filesIn = dir =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(e => e.isFile())
    .map(e => join(e.parentPath, e.name))

const files = filesIn(helpDir).map(f => f.slice(helpDir.length + 1))
if (files.join() !== 'en/help.html') {
  bad.push(`static/help holds ${files.length} files, not en/help.html alone`)
}

const page = join(helpDir, 'en/help.html')
const text = existsSync(page) ? readFileSync(page, 'utf-8') : ''
const names = (text.match(/Delta\s+Chat/g) ?? []).length
if (names !== 1 || !text.includes('based on Delta Chat')) {
  bad.push(`"Delta Chat" appears ${names} times; want once, in the credit`)
}

const ids = new Set([...text.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]))
const linked = new Set()
for (const file of filesIn(src).filter(f => /\.tsx?$/.test(f))) {
  const code = readFileSync(file, 'utf-8')
  for (const [, arg] of code.matchAll(/openHelpWindow\(([^)]*)\)/g)) {
    if (!arg) continue
    // a literal, or a const of the same file
    const value =
      arg.match(/^'([^']+)'$/)?.[1] ??
      code.match(new RegExp(`const ${arg} = '([^']+)'`))?.[1]
    if (value) linked.add(value)
    else bad.push(`${file}: cannot read the anchor in openHelpWindow(${arg})`)
  }
}
if (linked.size === 0) bad.push('no anchor found: the search is broken')
for (const [, href] of text.matchAll(/href="#([^"]+)"/g)) linked.add(href)
for (const anchor of [...linked, 'backup', 'multiclient']) {
  if (!ids.has(anchor)) bad.push(`no id="${anchor}" in the page`)
}

for (const line of bad) console.log(`check-help: ${line}`)
console.log(
  `check-help: ${bad.length ? 'FAIL' : 'ok'}: ${files.length} file(s), ` +
    `anchors ${[...linked].sort().join(' ')}`
)
process.exit(bad.length ? 1 : 0)
