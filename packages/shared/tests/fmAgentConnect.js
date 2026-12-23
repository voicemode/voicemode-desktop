//@ts-check
// fm: step 3 of "Set up your agent" against a stand-in for sessionphone, which
// keeps its account in files beside the log of how it was called.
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
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SOURCE = new URL(
  '../../target-electron/src/agent_connect.ts',
  import.meta.url
)
const INVITE = 'https://i.delta.chat/#ABCD&v=3&i=x&s=y&a=a%40b.org&n=Ada+L'

/** `link` holds until someone joined (a file), and one process at a time holds
 * the account, as the real one does */
const PHONE = `#!/bin/bash
cd "$AGENT_TEST" || exit 9
echo "$* DC=$(env | grep ^DC_ | sort | tr '\\n' ' ')" >> calls
case "$1 $2" in
  "invite "*) [[ -e account ]] || { echo "no invite - run setup first" >&2; exit 2; }
    echo "a warning of uv's" >&2; cat account ;;
  "setup "*) [[ -e no-setup ]] && { echo "no relay answered"; exit 1; }
    echo '${INVITE}' > account; echo "root: here"; echo "INVITE: $(cat account)"
    [[ -e no-box ]] && { echo "no box could be made" >&2; exit 2; }
    echo "hearing:   yes, checked before the phone is linked" ;;
  "link "*) [[ -e held ]] && { echo "the account is held"; exit 1; }
    touch held; trap 'rm -f held' EXIT
    for _ in $(seq 100); do [[ -e joined ]] && break; [[ -e nobody ]] && exit 124; sleep 0.05; done
    if [[ -e owner ]]; then echo "joined: You, linked for text; NOT approved to call"
    else touch owner; echo "joined: You, now the OWNER and the first approved caller"; fi ;;
  "bot status") [[ -e running ]] ;;
  "bot install") [[ -e held || -e no-bot ]] && { echo "the bot did not start"; exit 1; }
    sleep "$(cat slow 2>/dev/null || echo 0)"; touch running
    printf 'hearing:   %s\\nspeaking:  %s\\n' "$(cat hearing)" "$(cat speaking)" ;;
esac
`

/** it says where `session start` looks for an agent's file */
const SESSION = `#!/bin/bash
[[ "$*" == "path agent --config" ]] || exit 9
[[ -e "$AGENT_TEST/no-folder" ]] && { echo "no such verb"; exit 2; }
echo "$AGENT_TEST/agents"; echo "/x/y.py:12: a warning of python's" >&2
`

/** claude.md as `sessionkit setup` of 0.4.0 left it on an empty Mac */
const KITS = `You are claude, a Claude Code assistant.

Written by \`sessionkit setup\`. \`session start claude\` starts Claude as
claude, so the session hears mail to the box claude. Edit this file as you
like: setup never writes over it.
`

describe('fm: connect to your agent', () => {
  /** @type {string} */ let dir
  /** @type {any} */ let module
  /** @type {any} */ let page

  const file = (/** @type {string} */ name) => join(dir, name)
  const put = (/** @type {string} */ name, text = '') =>
    writeFileSync(file(name), text)
  const calls = () =>
    existsSync(file('calls'))
      ? readFileSync(file('calls'), 'utf8').split('\n').slice(0, -1)
      : []
  /** the verbs it was called with, in order */
  const verbs = () => calls().map(line => line.split(/ (?:-|DC=)/)[0].trim())
  const tool = (/** @type {string} */ name, /** @type {string} */ body) => {
    mkdirSync(dirname(file(name)), { recursive: true })
    writeFileSync(file(name), body, { mode: 0o755 })
    return file(name)
  }
  const make = (/** @type {object} */ host = {}) =>
    new module.AgentConnect({
      dir: file("the app's data"),
      supported: true,
      // only the login shell knows where sessionphone is
      shell: tool(
        'shell',
        `#!/bin/bash\nPATH="$AGENT_TEST/bin:/usr/bin:/bin"; eval "$2"\n`
      ),
      open: tool(
        'open',
        `#!/bin/bash\nprintf '%s\\n' "$@" > "$AGENT_TEST/opened"\n`
      ),
      ...host,
    })
  /** what Terminal was given to run */
  const opened = () =>
    readFileSync(readFileSync(file('opened'), 'utf8').split('\n')[2], 'utf8')
  /** what the page does on "Connect" */
  const connect = async (name = 'Ada L') => {
    const answer = await page.act('invite', name)
    if (answer.state !== 'join') return answer
    expect(answer.text).to.equal(INVITE)
    put('joined')
    return page.act('finish', name)
  }

  before(async () => {
    const built = mkdtempSync(join(tmpdir(), 'agent-built-'))
    const outfile = join(built, 'agent_connect.mjs')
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
    dir = mkdtempSync(join(tmpdir(), 'agent-connect-'))
    process.env.AGENT_TEST = dir
    tool('bin/sessionphone', PHONE)
    tool('bin/session', SESSION)
    put('hearing', 'yes. it answered')
    put('speaking', 'yes. ffmpeg is here')
    tool('agents/claude.md', KITS)
    // the app put the kit on this Mac itself (agent_setup.ts)
    tool("the app's data/operator.yes", '')
    page = make()
  })
  afterEach(() => {
    delete process.env.AGENT_TEST
    delete process.env.DC_TEST_DIR
    rmSync(dir, { recursive: true, force: true })
  })

  it('makes the agent, joins it, and only then starts its bot', async () => {
    expect((await page.act('look', '')).state).to.equal('none')
    expect(await connect()).to.deep.equal({ state: 'ring', text: '' })
    expect(verbs()).to.deep.equal([
      'invite',
      'invite',
      'setup',
      'link',
      'bot install',
    ])
    expect(calls()[2]).to.include(
      '--name=Ada L --relay=DCACCOUNT:https://chat.voicemode.dev/new '
    )
  })

  it("names the agent's seat, and keeps the app's own DC_ settings out", async () => {
    process.env.DC_TEST_DIR = '/the/app'
    await connect()
    // DC_SAY: the Operator's rule for its answers matches the bare name alone
    const ours = / DC=DC_AGENT=claude DC_SAY=dc-say $/
    for (const line of calls()) expect(line).to.match(ours)
  })

  for (const line of ['hearing', 'speaking']) {
    it(`does not say "Ring it" when ${line} is not a yes`, async () => {
      put(line, 'NO. yes, but nothing answered')
      expect((await connect()).state).to.equal('write')
    })
  }

  it('does not say "Ring it" to one the agent will not answer', async () => {
    put('owner')
    expect((await connect()).state).to.equal('write')
  })

  it('an agent already here is joined, and never a second one made', async () => {
    put('account', INVITE + '\n')
    put('running')
    expect(await page.act('look', '')).to.deep.equal({
      state: 'here',
      text: 'Ada L',
    })
    expect((await connect('Another')).state).to.equal('write')
    // and its bot holds the account, so nothing else may
    expect(verbs()).to.deep.equal(['invite', 'invite', 'bot status'])
  })

  it('an agent made and never linked is linked, and keeps its account', async () => {
    put('account', INVITE + '\n')
    expect((await connect()).state).to.equal('ring')
    expect(verbs()).to.deep.equal([
      'invite',
      'bot status',
      'link',
      'bot install',
    ])
  })

  it('writes who the Operator is before it makes the account', async () => {
    put('no-setup')
    await connect()
    const text = readFileSync(file('agents/claude.md'), 'utf8')
    expect(text).to.match(/^---\nname: claude\n/)
    // the kit refuses this one in the file of its default seat
    expect(text).to.not.include('permissionMode')
    expect(text).to.include('You are the Operator')
  })

  it('had the kit before: asks, and by itself changes nothing', async () => {
    rmSync(file("the app's data/operator.yes"))
    expect((await page.act('look', '')).state).to.equal('ask')
    expect((await connect()).state).to.equal('ring')
    expect((await page.act('start', '')).state).to.equal('opened')
    expect(readFileSync(file('agents/claude.md'), 'utf8')).to.equal(KITS)
    expect(opened()).to.equal('#!/bin/bash\nsession start claude\n')
  })

  it('had the kit before, and says yes: it is the Operator', async () => {
    rmSync(file("the app's data/operator.yes"))
    expect((await page.act('operator', '')).state).to.equal('none')
    expect((await page.act('look', '')).state).to.equal('none')
    expect((await connect()).state).to.equal('ring')
    expect(readFileSync(file('agents/claude.md'), 'utf8')).to.include(
      'You are the Operator'
    )
  })

  it("an agent file that is not the kit's own stays as it is", async () => {
    tool('agents/claude.md', `${KITS}\nAlways answer in French.\n`)
    expect((await page.act('look', '')).state).to.equal('none')
    expect((await connect()).state).to.equal('ring')
    expect((await page.act('start', '')).state).to.equal('opened')
    expect(readFileSync(file('agents/claude.md'), 'utf8')).to.include('French')
    expect(opened()).to.equal('#!/bin/bash\nsession start claude\n')
  })

  it('no folder for its file: no account is made, and no window', async () => {
    put('no-folder')
    expect((await connect()).state).to.equal('failed')
    expect((await page.act('start', '')).state).to.equal('failed')
    expect(verbs()).to.not.include('setup')
    expect(existsSync(file('opened'))).to.equal(false)
  })

  it('it may do nothing unasked but talk and read its guides', async () => {
    const text = readFileSync(new URL('operator_agent.ts', SOURCE), 'utf8')
    expect(text).to.include('\n  permission-mode: default\n')
    expect(text).to.not.match(/bypass|acceptEdits|dontAsk/i)
    const tools = text.match(/allowedTools: "(.*)"/)?.[1].split(',') ?? []
    expect(tools).to.deep.equal([
      'Skill',
      'Bash(mouth say:*)',
      'Bash(dc-say:*)',
      'Bash(dc-dm:*)',
      'Bash(dc-live:*)',
      'Bash(dc-hangup:*)',
      'Read(~/.claude/plugins/**)',
      'Bash(message list:*)',
      'Bash(message read:*)',
      'Bash(sessionkit --help)',
      'Bash(sessionphone --help)',
      'Bash(session list:*)',
    ])
  })

  it('nobody joined in time: no bot, and "Try again" links again', async () => {
    await page.act('invite', 'Ada L')
    put('nobody')
    expect((await page.act('finish', '')).state).to.equal('late')
    expect(verbs()).to.not.include('bot install')
    rmSync(file('nobody'))
    expect((await connect()).state).to.equal('ring')
  })

  it('a link that was refused: its words, and no bot is started', async () => {
    put('held')
    expect(await connect()).to.deep.equal({
      state: 'failed',
      text: 'the account is held\n',
    })
    expect(verbs()).to.not.include('bot install')
  })

  it('two presses hold the account once', async () => {
    await page.act('invite', 'Ada L')
    expect((await connect()).state).to.equal('ring')
    expect(verbs().filter(verb => verb === 'link')).to.have.length(1)
  })

  it('a bot that did not start: its words, and "Try again" goes on', async () => {
    put('no-bot')
    expect(await connect()).to.deep.equal({
      state: 'failed',
      text: 'the bot did not start\n',
    })
    rmSync(file('no-bot'))
    // the app is the owner still, so it may ring
    expect((await connect()).state).to.equal('ring')
    expect(verbs().filter(verb => verb === 'link')).to.have.length(1)
  })

  it('no account could be made: its words, and nothing is linked', async () => {
    put('no-setup')
    expect(await connect()).to.deep.equal({
      state: 'failed',
      text: 'no relay answered\n',
    })
    expect(verbs()).to.not.include('link')
  })

  it('a setup that made the account and then failed keeps the invite back', async () => {
    put('no-box')
    const { state, text } = await connect()
    expect(state).to.equal('failed')
    expect(text).to.include('no box could be made')
    expect(text).to.not.include('s=y')
  })

  it('a page opened again while it connects starts the bot once', async () => {
    put('slow', '0.5')
    await page.act('invite', 'Ada L')
    put('joined')
    const first = page.act('finish', '')
    await page.act('invite', 'Ada L')
    const both = await Promise.all([first, page.act('finish', '')])
    expect(both.map(answer => answer.state)).to.deep.equal(['ring', 'ring'])
    expect(verbs().filter(verb => verb === 'bot install')).to.have.length(1)
  })

  it('a link that ended before the page asked is not used again', async () => {
    await page.act('invite', 'Ada L')
    put('nobody')
    await page.link.ran
    rmSync(file('nobody'))
    expect((await connect()).state).to.equal('ring')
  })

  it('no sessionphone at all reads as failed', async () => {
    rmSync(file('bin/sessionphone'))
    expect((await page.act('look', '')).state).to.equal('none')
    expect((await connect()).state).to.equal('failed')
  })

  for (const [action, command] of [
    ['sign-in', 'claude'],
    ['start', 'session start claude'],
  ]) {
    it(`${action} runs "${command}" in Terminal, in its folder`, async () => {
      await connect()
      expect((await page.act(action, '')).state).to.equal('opened')
      const [flag, name, path] = readFileSync(file('opened'), 'utf8').split(
        '\n'
      )
      expect([flag, name]).to.deep.equal(['-a', 'Terminal'])
      expect(opened()).to.equal(
        `#!/bin/bash\nmkdir -p ~/Operator && cd ~/Operator\n${command}\n`
      )
      expect(statSync(path).mode & 0o777).to.equal(0o700)
    })
  }

  it('does nothing at all on a Mac the kit does not run on', async () => {
    page = make({ supported: false })
    for (const action of ['look', 'invite', 'finish', 'sign-in', 'start'])
      expect((await page.act(action, 'Ada L')).state).to.equal('failed')
    expect(calls()).to.deep.equal([])
    expect(existsSync(file('opened'))).to.equal(false)
  })
})
