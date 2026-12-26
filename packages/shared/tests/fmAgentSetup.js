//@ts-check
// fm: "Set up your agent" against a stand-in for Session Kit's installer, a
// login shell and macOS's `open`. Each of them writes down how it was called.
import { afterEach, before, beforeEach, describe, it } from 'mocha'
import { expect } from 'chai'
import { buildSync } from 'esbuild'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SOURCE = new URL(
  '../../target-electron/src/agent_setup.ts',
  import.meta.url
)

/** says how it was called; `--check` is content when $here is on the PATH, or
 * when a file `installed` lies beside the call log */
const INSTALLER = `#!/usr/bin/env bash
main() {
  echo "$* PATH=$PATH" >> "$AGENT_TEST/calls"
  case "$1" in
    --dry-run) echo "the plan: $*"; [[ -e "$AGENT_TEST/stuck" ]] && kill -9 $$
      exit "$(cat "$AGENT_TEST/dry" 2>/dev/null || echo 0)" ;;
    --check) [[ -e "$AGENT_TEST/installed" && ":$PATH:" == *:/new/brew:* ]] ;;
    *) while [[ -e "$AGENT_TEST/asks" ]]; do sleep 0.05; done
      exit "$(cat "$AGENT_TEST/answer" 2>/dev/null || echo 0)" ;;
  esac
}
main "$@"
`

/** Terminal: it runs what it is given, and says each time that it was called */
const TERMINAL = `
printf '%s\n' "$@" > "$AGENT_TEST/opened"; echo "\${3##*/}" >> "$AGENT_TEST/opens"
[[ -n "$3" ]] || exit 0
"$3" > /dev/null 2>&1 &
echo $! > "$AGENT_TEST/terminal"`

describe('fm: set up your agent', () => {
  /** @type {string} */ let dir
  /** @type {any} */ let module
  /** @type {any} */ let page

  const file = (/** @type {string} */ name) => join(dir, name)
  const read = (/** @type {string} */ name) => readFileSync(file(name), 'utf8')
  const calls = () => (existsSync(file('calls')) ? read('calls') : '')
  const tool = (/** @type {string} */ name, /** @type {string} */ body) => {
    writeFileSync(file(name), `#!/bin/bash\n${body}\n`, { mode: 0o755 })
    return file(name)
  }
  const make = (/** @type {object} */ host = {}) =>
    new module.AgentSetup({
      dir: file("the app's data"),
      supported: true,
      fetchText: async () => INSTALLER,
      // a login shell that greets the person, and reads its PATH from a file
      shell: tool(
        'shell',
        `echo 'Welcome!'; PATH=$(/bin/cat "$AGENT_TEST/path"); eval "$2"`
      ),
      open: tool('open', `printf '%s\\n' "$@" > "$AGENT_TEST/opened"`),
      ...host,
    })
  /** what Terminal does with the file it is given */
  const terminal = () => spawnSync(read('opened').split('\n')[2])
  /** each time Terminal was opened: with what, or '' to come to the front */
  const opens = () => read('opens').split('\n').slice(0, -1)
  /** closes that window, and all that runs in it */
  const closeWindow = () => {
    if (!existsSync(file('terminal'))) return
    const pid = read('terminal').trim()
    spawnSync('/usr/bin/pkill', ['-P', pid])
    spawnSync('/bin/kill', [pid])
    rmSync(file('terminal'))
  }

  before(async () => {
    const built = mkdtempSync(join(tmpdir(), 'agent-built-'))
    const outfile = join(built, 'agent_setup.mjs')
    buildSync({
      entryPoints: [fileURLToPath(SOURCE)],
      outfile,
      platform: 'node',
      format: 'esm',
      bundle: true,
    })
    module = await import(pathToFileURL(outfile).href)
    rmSync(built, { recursive: true, force: true })
  })
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'agent-setup-'))
    process.env.AGENT_TEST = dir
    writeFileSync(file('path'), '/usr/bin:/bin')
    page = make()
  })
  afterEach(() => {
    closeWindow()
    delete process.env.AGENT_TEST
    rmSync(dir, { recursive: true, force: true })
  })

  it('shows the plan as the installer prints it, and installs nothing', async () => {
    expect(await page.act('check', true)).to.deep.equal({
      state: 'plan',
      text: 'the plan: --dry-run\n',
    })
    expect(
      calls()
        .split('\n')
        .map(line => line.split(' ')[0])
    ).to.deep.equal(['--dry-run', '--check', ''])
  })

  it('hands the choice without voice to every run of the installer', async () => {
    await page.act('check', false)
    await page.act('install', false)
    terminal()
    await page.act('verify', false)
    const lines = calls().trim().split('\n')
    expect(lines).to.have.length(4)
    for (const line of lines) expect(line).to.include('--no-speech ')
  })

  it("gives the installer the login shell's PATH, not the app's", async () => {
    writeFileSync(file('path'), '/their/own:/usr/bin:/bin')
    await page.act('check', true)
    for (const line of calls().trim().split('\n'))
      expect(line).to.include('PATH=/their/own:/usr/bin:/bin')
  })

  it('asks the shell again after the install, which changes its PATH', async () => {
    await page.act('check', true)
    writeFileSync(file('installed'), '')
    expect((await page.act('verify', true)).state).to.equal('closed')
    writeFileSync(file('path'), '/new/brew:/usr/bin:/bin')
    expect((await page.act('verify', true)).state).to.equal('ready')
  })

  it('goes on with its own PATH when the shell gives none', async () => {
    page = make({ shell: tool('mute', 'exit 1') })
    expect((await page.act('check', true)).state).to.equal('plan')
    expect(calls()).to.include(`PATH=${process.env.PATH}`)
  })

  it('a job that a login file leaves running does not hold the page', async () => {
    page = make({
      shell: tool(
        'jobs',
        `sleep 20 & PATH=/their/own:/usr/bin:/bin; eval "$2"`
      ),
    })
    expect((await page.act('check', true)).state).to.equal('plan')
    expect(calls()).to.include('PATH=/their/own:')
  })

  it('a shell that never ends is given up, with its jobs', async function () {
    this.timeout(15_000)
    await page.act('check', true)
    page.host.shell = tool('stuck-shell', 'sleep 60 & sleep 60')
    expect((await page.act('verify', true)).state).to.equal('closed')
    expect(calls().trim().split('\n').pop()).to.include(
      `PATH=${process.env.PATH}`
    )
  })

  it('opens the bytes it showed in Terminal, by name', async () => {
    await page.act('check', true)
    page.host.fetchText = async () => {
      throw new Error('fetched twice')
    }
    expect((await page.act('install', true)).state).to.equal('waiting')
    const [flag, name, command] = read('opened').split('\n')
    expect([flag, name]).to.deep.equal(['-a', 'Terminal'])
    expect(statSync(command).mode & 0o777).to.equal(0o700)
    expect(readFileSync(join(command, '../install.sh'), 'utf8')).to.equal(
      INSTALLER
    )
  })

  it('remembers that it put the kit here, and not where it was', async () => {
    await page.act('check', true)
    writeFileSync(file('path'), `${dir}/bin:/usr/bin:/bin`)
    mkdirSync(file('bin'))
    tool('bin/session', 'echo /its/folder')
    await page.act('install', true)
    expect(existsSync(file("the app's data/operator.yes"))).to.equal(false)
    terminal()
    rmSync(file('bin/session'))
    await page.act('install', true)
    expect(existsSync(file("the app's data/operator.yes"))).to.equal(true)
  })

  describe('its window', () => {
    const now = Date.now
    const ask = async (/** @type {string} */ action) =>
      (await page.act(action, true)).state
    beforeEach(async () => {
      page = make({ open: tool('terminal-app', TERMINAL) })
      writeFileSync(file('asks'), '')
      await page.act('check', true)
    })
    afterEach(() => {
      Date.now = now
    })

    it('is waited for, shown, and never one of two', async () => {
      expect(await ask('install')).to.equal('waiting')
      expect(await ask('ended')).to.equal('waiting')
      expect(await ask('verify')).to.equal('waiting')
      expect(await ask('window')).to.equal('waiting')
      expect(await ask('install')).to.equal('waiting')
      expect(opens()).to.deep.equal(['install.command', '', ''])
    })

    it('closed halfway: said at once, and the installer still gives the tick', async () => {
      await page.act('install', true)
      expect(await ask('ended')).to.equal('waiting')
      closeWindow()
      expect(await ask('ended')).to.equal('closed')
      expect(await ask('verify')).to.equal('closed')
      writeFileSync(file('installed'), '')
      writeFileSync(file('path'), '/new/brew:/usr/bin:/bin')
      expect(await ask('verify')).to.equal('ready')
      // and it may be opened again
      expect(await ask('install')).to.equal('waiting')
      expect(opens()).to.deep.equal(['install.command', 'install.command'])
    })

    it('two presses at once open one', async () => {
      await Promise.all([page.act('install', true), page.act('install', true)])
      expect(opens()).to.deep.equal(['install.command'])
    })

    it('is on its way for ten seconds, and then it was closed', async () => {
      tool('terminal-app', 'echo "${3##*/}" >> "$AGENT_TEST/opens"')
      await page.act('install', true)
      expect(await ask('ended')).to.equal('waiting')
      await page.act('install', true)
      expect(opens()).to.deep.equal(['install.command', ''])
      Date.now = () => now() + 10_000
      expect(await ask('ended')).to.equal('closed')
    })
  })

  it('a check that ran out of time says so, and shows no half a plan', async () => {
    writeFileSync(file('stuck'), '')
    expect(await page.act('check', true)).to.deep.equal({
      state: 'slow',
      text: '',
    })
  })

  for (const [answer, state] of [
    ['4', 'declined'],
    ['1', 'stopped'],
    ['130', 'stopped'],
    // it ended well, and left steps for the person: no tick
    ['0', 'stopped'],
  ]) {
    it(`exit ${answer} with something missing reads as ${state}`, async () => {
      await page.act('check', true)
      await page.act('install', true)
      writeFileSync(file('answer'), answer)
      terminal()
      expect((await page.act('ended', true)).state).to.equal('stopped')
      expect((await page.act('verify', true)).state).to.equal(state)
    })
  }

  it('an old exit code does not end a new run', async () => {
    await page.act('check', true)
    await page.act('install', true)
    writeFileSync(file('answer'), '4')
    terminal()
    await page.act('install', true)
    expect((await page.act('ended', true)).state).to.equal('waiting')
  })

  it("the installer's own refusal is shown, with its words", async () => {
    writeFileSync(file('dry'), '3')
    expect(await page.act('check', true)).to.deep.equal({
      state: 'refused',
      text: 'the plan: --dry-run\n',
    })
  })

  for (const [what, text] of [
    ['a sign-in page', '<!doctype html><title>Hotel WiFi</title>'],
    ['half a download', INSTALLER.slice(0, -10)],
    ['nothing', ''],
  ]) {
    it(`${what} is never run as the installer`, async () => {
      page = make({ fetchText: async () => text })
      expect((await page.act('check', true)).state).to.equal('offline')
      expect(calls()).to.equal('')
    })
  }

  it('says offline when the fetch fails', async () => {
    page = make({
      fetchText: async () => {
        throw new Error('no network')
      },
    })
    expect((await page.act('check', true)).state).to.equal('offline')
  })

  it('does nothing at all on a Mac the kit does not run on', async () => {
    page = make({
      supported: false,
      fetchText: async () => {
        throw new Error('fetched')
      },
    })
    for (const action of ['check', 'install', 'window', 'ended', 'verify'])
      expect((await page.act(action, true)).state).to.equal('unsupported')
    expect(calls()).to.equal('')
    expect(existsSync(file('opened'))).to.equal(false)
  })
})
