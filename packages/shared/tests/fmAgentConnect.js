//@ts-check
// fm: step 3 of "Set up your agent" against a stand-in for sessionphone, which
// keeps its account in files beside the log of how it was called.
import { afterEach, before, beforeEach, describe, it } from 'mocha'
import { expect } from 'chai'
import { buildSync } from 'esbuild'
import { spawnSync } from 'node:child_process'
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
  "bot status") [[ -e running ]] || exit 1
    printf 'hearing:  %s\\nspeaking: %s\\n' "$(cat hearing)" "$(cat speaking)" ;;
  "bot install") [[ -e held || -e no-bot ]] && { echo "the bot did not start"; exit 1; }
    sleep "$(cat slow 2>/dev/null || echo 0)"; touch running
    printf 'hearing:   %s\\nspeaking:  %s\\n' "$(cat hearing)" "$(cat speaking)" ;;
esac
`

/** It says which file `session start` reads, as the kit's 0.4.0 does; and no
 * folder but the test's own, so that nobody's real agent is written over. */
const SESSION = `#!/bin/bash
[[ "$*" == "start claude" ]] && { echo x >> "$AGENT_TEST/started"; exec sleep 20; }
[[ "$*" == "path agent claude --json" ]] || exit 9
[[ -e "$AGENT_TEST/no-folder" ]] && { echo "no such verb"; exit 2; }
dir="\${AGENTS_DIR:-$AGENT_TEST/agents}"; [[ "$dir" == "$AGENT_TEST"/* ]] || exit 9
file="$dir/claude.md"; own=false; why=
if [[ -d "$dir/claude" ]]; then file="$dir/claude/claude.md"
  [[ -e "$file" ]] || { file=; why=', "refused": "claude.md is missing inside it"'; }
elif [[ ! -e "$file" ]]; then file=/the/kits/default_seat.md; own=true; fi
echo "/x/y.py:12: a warning of python's" >&2
echo '{"items": {"agents": {"path": "'"$dir"'"}, "config": {"file": "'"$file"'", "builtin": '"$own$why"'}}}'
`

/** Who hears the agent's box, in the kit's words; its bot is not one of them */
const MESSAGE = `#!/bin/bash
[[ "$*" == "subscription list claude" ]] || exit 9
echo "claude   seat box"
echo "-- $(cat "$AGENT_TEST/hear" 2>/dev/null || echo '0 hear') it; no live listener on it"
`

/** `claude auth status`: 1 when nobody is signed in. A key in the variables it
 * was started with is a sign-in too, and so is another company's cloud. */
const CLAUDE = `#!/bin/bash
[[ "$*" == "auth status" ]] || exit 9
[[ -e "$AGENT_TEST/signed-out" && -z "$ANTHROPIC_API_KEY$CLAUDE_CODE_USE_BEDROCK" ]] && { printf '{\\n  "loggedIn": false\\n}\\n'; exit 1; }
printf '{\\n  "loggedIn": true\\n}\\n'
`

/** Terminal: it runs what it is given, and stays open as long as that runs.
 * Its home is the test's folder, for the agent's own is made there. */
const TERMINAL = `#!/bin/bash
printf '%s\\n' "$@" > "$AGENT_TEST/opened"
[[ -n "$3" ]] || exit 0
HOME="$AGENT_TEST" PATH="$AGENT_TEST/bin:/usr/bin:/bin" "$3" > /dev/null 2>&1 &
echo $! > "$AGENT_TEST/terminal"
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
  /** @type {any} */ let agentStep
  /** @type {any} */ let page
  const theirs = process.env.AGENTS_DIR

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

  /** closes the agent's window, and all that runs in it */
  const closeWindow = () => {
    if (!existsSync(file('terminal'))) return
    const pid = readFileSync(file('terminal'), 'utf8').trim()
    spawnSync('/usr/bin/pkill', ['-P', pid])
    spawnSync('/bin/kill', [pid])
    rmSync(file('terminal'))
  }

  before(async () => {
    const built = mkdtempSync(join(tmpdir(), 'agent-built-'))
    const load = async (
      /** @type {URL} */ source,
      /** @type {string} */ to
    ) => {
      const outfile = join(built, to)
      buildSync({
        entryPoints: [fileURLToPath(source)],
        outfile,
        platform: 'node',
        format: 'esm',
        bundle: true,
      })
      return import(pathToFileURL(outfile).href)
    }
    module = await load(SOURCE, 'agent_connect.mjs')
    const shared = new URL('../agentSetup.ts', import.meta.url)
    agentStep = (await load(shared, 'agentSetup.mjs')).agentStep
    rmSync(built, { recursive: true, force: true })
  })
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'agent-connect-'))
    process.env.AGENT_TEST = dir
    // whoever runs these tests may have agents of their own
    delete process.env.AGENTS_DIR
    tool('bin/sessionphone', PHONE)
    tool('bin/session', SESSION)
    tool('bin/message', MESSAGE)
    tool('bin/claude', CLAUDE)
    put('hearing', 'yes. it answered')
    put('speaking', 'yes. ffmpeg is here')
    tool('agents/claude.md', KITS)
    // the app put the kit on this Mac itself (agent_setup.ts)
    tool("the app's data/operator.yes", '')
    page = make()
  })
  afterEach(() => {
    closeWindow()
    delete process.env.AGENT_TEST
    delete process.env.DC_TEST_DIR
    delete process.env.ANTHROPIC_API_KEY
    if (theirs !== undefined) process.env.AGENTS_DIR = theirs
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
    it(`does not say "Call it" when ${line} is not a yes`, async () => {
      put(line, 'NO. yes, but nothing answered')
      expect((await connect()).state).to.equal('write')
    })
  }

  it('does not say "Call it" to one the agent will not answer', async () => {
    put('owner')
    expect((await connect()).state).to.equal('write')
  })

  it('an agent already here is joined, and never a second one made', async () => {
    put('account', INVITE + '\n')
    put('running')
    expect(await page.act('look', '')).to.deep.equal({
      state: 'here',
      text: 'Ada L',
      ask: false,
      bot: { address: 'a@b.org', voice: true },
    })
    expect((await connect('Another')).state).to.equal('write')
    // and its bot holds the account, so nothing else may
    const look = ['invite', 'bot status']
    expect(verbs()).to.deep.equal([...look, ...look])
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

  it('an agent made before the Operator: offered, and a yes keeps its account', async () => {
    rmSync(file("the app's data/operator.yes"))
    put('account', INVITE + '\n')
    put('running')
    const bot = { address: 'a@b.org', voice: true }
    const offered = { state: 'here', text: 'Ada L', ask: true, bot }
    expect(await page.act('look', '')).to.deep.equal(offered)
    // no answer, no change
    expect(readFileSync(file('agents/claude.md'), 'utf8')).to.equal(KITS)
    expect(await page.act('operator', '')).to.deep.equal({
      state: 'here',
      text: 'Ada L',
    })
    expect(readFileSync(file('agents/claude.md'), 'utf8')).to.include(
      'You are the Operator'
    )
    expect((await page.act('look', '')).ask).to.equal(false)
    expect(verbs()).to.not.include('setup')
  })

  it('an agent whose file the person wrote is never offered', async () => {
    rmSync(file("the app's data/operator.yes"))
    put('account', INVITE + '\n')
    tool('agents/claude.md', `${KITS}\nAlways answer in French.\n`)
    expect((await page.act('look', '')).ask).to.equal(false)
  })

  it('no agent file, and no folder for it: it is the Operator all the same', async () => {
    rmSync(file('agents'), { recursive: true })
    expect((await connect()).state).to.equal('ring')
    expect(readFileSync(file('agents/claude.md'), 'utf8')).to.include(
      'You are the Operator'
    )
  })

  it('an agent with a folder of its own is theirs, and never offered', async () => {
    rmSync(file("the app's data/operator.yes"))
    rmSync(file('agents/claude.md'))
    tool('agents/claude/claude.md', 'You are Ada.\n')
    put('account', INVITE + '\n')
    expect((await page.act('look', '')).ask).to.equal(false)
    await page.act('operator', '')
    expect((await page.act('start', '')).state).to.equal('opened')
    expect(existsSync(file('agents/claude.md'))).to.equal(false)
    expect(readFileSync(file('agents/claude/claude.md'), 'utf8')).to.equal(
      'You are Ada.\n'
    )
    expect(opened()).to.equal('#!/bin/bash\nsession start claude\n')
  })

  it('an agent the kit will not start: its words, and no window', async () => {
    rmSync(file('agents/claude.md'))
    mkdirSync(file('agents/claude'))
    expect(await page.act('start', '')).to.deep.equal({
      state: 'failed',
      text: 'claude.md is missing inside it',
    })
    expect(existsSync(file('opened'))).to.equal(false)
  })

  it("writes where the person's own shell has the kit look", async () => {
    const shell = tool(
      'their-shell',
      `#!/bin/bash\nPATH="$AGENT_TEST/bin:/usr/bin:/bin"; AGENTS_DIR="$AGENT_TEST/theirs"; eval "$2"\n`
    )
    page = make({ shell })
    expect((await connect()).state).to.equal('ring')
    expect(readFileSync(file('theirs/claude.md'), 'utf8')).to.include(
      'You are the Operator'
    )
    expect(readFileSync(file('agents/claude.md'), 'utf8')).to.equal(KITS)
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
      // whole: `session start NAME` still asks
      'Bash(session start --list-agents)',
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

  it('an agent here whose bot is down is not one to start yet', async () => {
    put('account', INVITE + '\n')
    expect((await page.act('look', '')).bot).to.equal(undefined)
  })

  it('an agent with no voice: the page may not say "Call it"', async () => {
    put('account', INVITE + '\n')
    put('running')
    put('speaking', 'NO. ffmpeg is missing')
    expect((await page.act('look', '')).bot.voice).to.equal(false)
  })

  it('starts the agent in Terminal, in its folder', async () => {
    await connect()
    expect((await page.act('start', '')).state).to.equal('opened')
    const [flag, name, path] = readFileSync(file('opened'), 'utf8').split('\n')
    expect([flag, name]).to.deep.equal(['-a', 'Terminal'])
    expect(opened()).to.equal(
      '#!/bin/bash\nmkdir -p ~/Operator && cd ~/Operator\nsession start claude\n'
    )
    expect(statSync(path).mode & 0o777).to.equal(0o700)
  })

  describe('where the agent stands', () => {
    const stand = async () => (await page.act('stand', '')).state
    beforeEach(() => {
      page = make({ open: tool('terminal-app', TERMINAL) })
    })

    it('its window, then its ear, then neither', async () => {
      expect(await stand()).to.equal('idle')
      await page.act('start', '')
      expect(await page.act('stand', '')).to.deep.equal({
        state: 'starting',
        text: '',
        window: true,
      })
      put('hear', '1 hears')
      expect(await page.act('stand', '')).to.deep.equal({
        state: 'hears',
        text: '',
        signedOut: false,
        window: true,
      })
      rmSync(file('hear'))
      closeWindow()
      expect(await stand()).to.equal('idle')
    })

    it('an agent started by hand hears too, with no window to show', async () => {
      put('hear', '12 hear')
      const { state, window } = await page.act('stand', '')
      expect([state, window]).to.deep.equal(['hears', false])
    })

    it('says when nobody is signed in to Claude', async () => {
      put('signed-out')
      expect((await page.act('stand', '')).signedOut).to.equal(true)
      put('hear', '1 hears')
      expect((await page.act('stand', '')).signedOut).to.equal(true)
    })

    it("what their login files set counts, but a key the kit keeps back doesn't", async () => {
      put('signed-out')
      const shell = (/** @type {string} */ last) =>
        tool(
          'their-shell',
          `#!/bin/bash\nPATH="$AGENT_TEST/bin:/usr/bin:/bin"; ${last}\n`
        )
      const out = async () => (await page.act('stand', '')).signedOut
      const cloud = shell('export CLAUDE_CODE_USE_BEDROCK=1; eval "$2"')
      page = make({ shell: cloud })
      expect(await out()).to.equal(false)
      page = make({ shell: shell('export ANTHROPIC_API_KEY=x; eval "$2"') })
      expect(await out()).to.equal(true)
      // an app that was itself started with a key: the agent has none of it
      process.env.ANTHROPIC_API_KEY = 'x'
      expect(await out()).to.equal(true)
      // its own file hands it on
      const inherit = 'environment:\n  inherit: [ANTHROPIC_API_KEY]'
      tool('agents/claude.md', `---\nname: claude\n${inherit}\n---\nAda.\n`)
      // the file is read once for each page
      expect(await out()).to.equal(true)
      await page.act('look', '')
      expect(await out()).to.equal(false)
      tool('agents/claude.md', KITS)
      await page.act('look', '')
      // a shell that does not say yes leaves it at the no
      page = make({ shell: shell('[[ "$2" == claude* ]] || eval "$2"') })
      expect(await out()).to.equal(true)
    })

    it('no word from the kit is not an agent that hears', async () => {
      tool('bin/message', '#!/bin/bash\necho "-- 1 hears it"; exit 2\n')
      expect(await stand()).to.equal('idle')
      rmSync(file('bin/message'))
      expect(await stand()).to.equal('idle')
    })

    it('never starts a second agent beside a live one', async () => {
      await page.act('start', '')
      expect(await stand()).to.equal('starting')
      expect((await page.act('start', '')).state).to.equal('opened')
      // it brought the window to the front instead
      const last = readFileSync(file('opened'), 'utf8')
      expect(last).to.equal('-a\nTerminal\n')
      closeWindow()
      put('hear', '1 hears')
      await page.act('start', '')
      expect(readFileSync(file('opened'), 'utf8')).to.equal(last)
      expect(readFileSync(file('started'), 'utf8')).to.equal('x\n')
    })
  })

  describe('a window that takes its time', () => {
    const now = Date.now
    /** what `open` was asked to run; '' when only to come to the front */
    const opens = () => {
      if (!existsSync(file('opens'))) return []
      const asked = readFileSync(file('opens'), 'utf8').split('\n').slice(0, -1)
      return asked.map(path => path.split('/').pop())
    }
    beforeEach(() => {
      const open = '#!/bin/bash\nprintf "%s\\n" "$3" >> "$AGENT_TEST/opens"\n'
      page = make({ open: tool('slow-terminal', open) })
    })
    afterEach(() => {
      Date.now = now
    })

    it('two presses at once open one', async () => {
      const both = [page.act('start', ''), page.act('start', '')]
      // and a page opened just then sees it on its way
      const coming = { state: 'starting', text: '', window: false }
      expect(await page.act('stand', '')).to.deep.equal(coming)
      expect(opens()).to.deep.equal([])
      for (const { state } of await Promise.all(both))
        expect(state).to.equal('opened')
      expect(opens()).to.deep.equal(['session-start-claude.command'])
    })

    it('that could not be opened is not on its way', async () => {
      page = make({ open: tool('no-terminal', '#!/bin/bash\nexit 1\n') })
      expect((await page.act('start', '')).state).to.equal('failed')
      expect((await page.act('stand', '')).state).to.equal('idle')
    })

    it('is on its way for ten seconds, for every page, and then is not', async () => {
      await page.act('start', '')
      const { state, window } = await page.act('stand', '')
      expect([state, window]).to.deep.equal(['starting', false])
      await page.act('start', '')
      expect(opens()).to.deep.equal(['session-start-claude.command', ''])
      Date.now = () => now() + 10_000
      expect((await page.act('stand', '')).state).to.equal('idle')
      await page.act('start', '')
      expect(opens()).to.have.length(3)
      expect(opens()[2]).to.equal('session-start-claude.command')
    })
  })

  describe('what the page shows', () => {
    const idle = { state: 'idle', signedOut: false }
    const start = { at: 'start', missed: undefined, signedOut: false }

    it('one step for each answer', () => {
      expect(agentStep(null, idle, 0)).to.deep.equal(start)
      const there = { state: 'starting', window: true }
      expect(agentStep(null, there, 0)).to.deep.include({
        at: 'starting',
        window: true,
      })
      expect(agentStep(null, { state: 'hears' }, 0).at).to.equal('ready')
      const out = { state: 'hears', signedOut: true }
      expect(agentStep(null, out, 0).at).to.equal('signed-out')
    })

    it('pressed, and no window came: it says so', () => {
      const pressed = { at: 'starting', pressed: 1000 }
      // this look was asked before the press
      expect(agentStep(pressed, idle, 999)).to.equal(pressed)
      const coming = { state: 'starting', window: false }
      const still = agentStep(pressed, coming, 4000)
      expect(still).to.deep.equal({ ...pressed, window: false })
      const missed = agentStep(still, idle, 11_000)
      expect(missed).to.deep.equal({ ...start, missed: true })
      // until the next press
      expect(agentStep(missed, idle, 14_000).missed).to.equal(true)
    })

    it('a window that was there and is gone is believed at once', () => {
      const seen = agentStep(
        { at: 'starting', pressed: 1000 },
        { state: 'starting', window: true },
        2000
      )
      expect(agentStep(seen, idle, 3000)).to.deep.equal(start)
    })

    it('an answer it can not use changes nothing', () => {
      const ready = { at: 'ready' }
      expect(agentStep(ready, { state: 'failed' }, 0)).to.equal(ready)
    })
  })

  it('does nothing at all on a Mac the kit does not run on', async () => {
    page = make({ supported: false })
    for (const action of ['look', 'invite', 'finish', 'stand', 'start'])
      expect((await page.act(action, 'Ada L')).state).to.equal('failed')
    expect(calls()).to.deep.equal([])
    expect(existsSync(file('opened'))).to.equal(false)
  })
})
