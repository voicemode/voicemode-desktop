// fm: step 3 of "Set up your agent". Session Kit's sessionphone makes the
// agent's account, the app joins its invite, and the agent's bot starts. No
// electron in here, so that the tests can run it
// (packages/shared/tests/fmAgentConnect.js).
import { mkdir, readFile, writeFile } from 'fs/promises'
import { dirname, join } from 'path'

import { ourRelays } from '@deltachat-desktop/shared/fmRelays.js'

import { mayBeOperator, run, shellEnv, TerminalWindow } from './agent_setup.js'
import { KIT_DEFAULT, OPERATOR, OPERATOR_FOLDER } from './operator_agent.js'

import type { AgentSetupHost, Ran } from './agent_setup.js'
import type {
  AgentConnectAction,
  AgentConnectResult,
} from '@deltachat-desktop/shared/agentSetup.js'

/** the agent's seat: `session start claude`, and its bot writes to it */
const AGENT = 'claude'

/** The agent starts where the person did. By itself `setup` takes the public
 * relay that answers fastest, and the two then meet over a third party's. */
const RELAY = `DCACCOUNT:https://${ourRelays[0]}/new`

/** What `session start` keeps from an agent, whatever their shell has, unless
 * the agent's own file names it. */
const KEYS = [
  'CLAUDE_CODE_OAUTH_TOKEN',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
]

/** `sessionphone link`, when nobody joined in time */
const NOBODY_JOINED = 124

/** the invite, out of whatever else `invite` or `setup` printed */
const inviteIn = ({ code, text }: Ran) =>
  code === 0
    ? text.match(/^(?:INVITE: )?((?:https|openpgp4fpr):\S+)$/im)?.[1]
    : undefined

const partIn = (invite: string, key: 'a' | 'n') =>
  new URLSearchParams(invite.replace(/^[^&]*/, '')).get(key) ?? ''
const nameIn = (invite: string) => partIn(invite, 'n')

/** Its words, for the page. A failed `setup` prints the invite too, and a
 * person may show this text to whoever helps them: its secret stays here. */
const failed = (text: string): AgentConnectResult => ({
  state: 'failed',
  text: text.replace(/\S+&s=\S+/g, '…'),
})

const saysYes = (text: string, line: 'hearing' | 'speaking') =>
  new RegExp(`^${line}: +yes\\b`, 'm').test(text)
const canTalk = (text: string) =>
  saysYes(text, 'hearing') && saysYes(text, 'speaking')

export class AgentConnect {
  /** The agent's side of the handshake; null when its bot answers the join.
   * One that ended well is kept: if the bot then does not start, "Try again"
   * goes on from there. */
  private link: { ran: Promise<Ran>; bad: boolean } | null = null
  /** a page closed and opened again asks for the same end twice */
  private finishing: Promise<AgentConnectResult> | null = null
  /** a page looks every few seconds, and the kit's own calls asked the shell */
  private env: Promise<NodeJS.ProcessEnv> | null = null
  /** Whether the agent's own file names a key. It takes a login shell to find
   * that file, so it is asked once and not at every look. */
  private ownKey: Promise<boolean> | null = null
  /** a start on its way: two presses, from one page or two, are one window */
  private starting: Promise<AgentConnectResult> | null = null
  /** The agent's own. The kit knows of no agent before Claude's first questions
   * are answered; its window is there from the start. */
  private readonly terminal: TerminalWindow

  constructor(private readonly host: AgentSetupHost) {
    this.terminal = new TerminalWindow(host, `session-start-${AGENT}.command`)
  }

  async act(
    action: AgentConnectAction,
    name: string
  ): Promise<AgentConnectResult> {
    if (!this.host.supported) return failed('')
    switch (action) {
      case 'look':
        return this.look()
      case 'invite':
        return this.invite(name)
      case 'finish':
        return (this.finishing ??= this.finish().finally(
          () => (this.finishing = null)
        ))
      case 'operator':
        return this.operator()
      case 'stand':
        return this.stand()
      case 'start':
        return (this.starting ??= this.start().finally(
          () => (this.starting = null)
        ))
      case 'window':
        return this.window()
    }
  }

  private async kit(tool: string, args: string[], minutes = 2): Promise<Ran> {
    // `bot install` keeps every DC_ setting it is started with, and the app
    // has some of its own that mean something else. DC_SAY: a message's mail
    // names the command that answers it, by its full path if not told
    // otherwise, and the Operator may run only the bare one unasked.
    this.env = shellEnv(this.host.shell)
    const env = Object.entries(await this.env).filter(
      ([key]) => !key.startsWith('DC_')
    )
    return run(
      tool,
      args,
      { ...Object.fromEntries(env), DC_AGENT: AGENT, DC_SAY: 'dc-say' },
      minutes * 60_000
    )
  }

  private phone(args: string[], minutes?: number): Promise<Ran> {
    return this.kit('sessionphone', args, minutes)
  }

  /** The file that `session start` reads for this seat, by the kit's own word:
   * claude.md, or claude/claude.md for an agent with a folder of its own. With
   * neither it starts its built-in default, and claude.md is where a file of
   * theirs would go. */
  private async agentFile() {
    const { code, text } = await this.kit('session', [
      'path',
      'agent',
      AGENT,
      '--json',
    ])
    const none = { path: null, said: text, now: null }
    if (code !== 0) return none
    try {
      const line = text.split('\n').find(part => part.startsWith('{')) ?? ''
      const { agents, config } = JSON.parse(line).items
      if (config.builtin) {
        const path = join(agents.path, `${AGENT}.md`)
        return { path, said: '', now: KIT_DEFAULT }
      }
      // it will not start this one, and says why
      if (!config.file) return { ...none, said: config.refused ?? text }
      const now = await readFile(config.file, 'utf8').catch(() => null)
      return { path: config.file as string, said: '', now }
    } catch (_error) {
      return none
    }
  }

  /** Makes that agent the Operator: only where the file is the kit's own, and
   * the app put the kit there itself or the person said yes. */
  private async makeOperator() {
    const { path, said, now } = await this.agentFile()
    if (path === null) return { path, said, now }
    const may = await mayBeOperator.said(this.host)
    if (now !== KIT_DEFAULT || !may) return { path, said, now }
    try {
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, OPERATOR)
    } catch (error) {
      return { path: null, said: String(error), now }
    }
    return { path, said, now: OPERATOR }
  }

  /** The person said yes. An agent that is here already keeps its account, its
   * name and its chat, and is the Operator from its next start. */
  private async operator(): Promise<AgentConnectResult> {
    await mayBeOperator.say(this.host)
    const invite = inviteIn(await this.phone(['invite']))
    if (!invite) return { state: 'none', text: '' }
    const { path, said } = await this.makeOperator()
    if (path === null) return failed(said)
    return { state: 'here', text: nameIn(invite) }
  }

  /** Whether anybody hears the agent's box, by the same question its bot asks
   * before it says on a call that nobody is there. */
  private async heard(env: NodeJS.ProcessEnv): Promise<boolean> {
    const ask = ['subscription', 'list', AGENT]
    const { code, text } = await run('message', ask, env, 15_000)
    return code === 0 && /^-- [1-9]\d* hears? it\b/m.test(text)
  }

  /** Whether the agent finds nobody signed in. A key in their login files does
   * not count: it never reaches the agent, unless its own file hands it on.
   * What else is set there does (CLAUDE_CODE_USE_BEDROCK), and an app opened
   * from the Dock has none of it: so a no is asked again in their own shell. */
  private async signedOut(env: NodeJS.ProcessEnv): Promise<boolean> {
    const bare = KEYS.flatMap(key => ['-u', key])
    const ask = [...bare, 'claude', 'auth', 'status']
    const { text } = await run('/usr/bin/env', ask, env, 15_000)
    if (!/"loggedIn": *false/.test(text)) return false
    this.ownKey ??= this.agentFile().then(({ now }) =>
      KEYS.some(key => now?.includes(key))
    )
    if (await this.ownKey) return false
    const shell = this.host.shell ?? process.env.SHELL ?? '/bin/zsh'
    const again = ['-ilc', `/usr/bin/env ${ask.join(' ')}`]
    const theirs = await run(shell, again, process.env, 15_000)
    return !/"loggedIn": *true/.test(theirs.text)
  }

  /** what the Mac says */
  private async seen(): Promise<AgentConnectResult> {
    const env = await (this.env ??= shellEnv(this.host.shell))
    const [hears, window] = await Promise.all([
      this.heard(env),
      this.terminal.there(),
    ])
    if (!hears && window) return { state: 'starting', text: '', window }
    const signedOut = await this.signedOut(env)
    return { state: hears ? 'hears' : 'idle', text: '', signedOut, window }
  }

  private async stand(): Promise<AgentConnectResult> {
    const seen = await this.seen()
    const coming = this.starting !== null || this.terminal.coming()
    if (seen.state !== 'idle' || !coming) return seen
    return { state: 'starting', text: '', window: false }
  }

  private async window(): Promise<AgentConnectResult> {
    const { code, text } = await this.terminal.show()
    return code === 0 ? { state: 'opened', text } : failed(text)
  }

  private async start(): Promise<AgentConnectResult> {
    // never a second agent beside a live one, whatever the page showed
    const { state } = await this.seen()
    if (state !== 'idle' || this.terminal.coming()) return this.window()
    const { path, said } = await this.makeOperator()
    if (path === null) return failed(said)
    return this.open()
  }

  private async look(): Promise<AgentConnectResult> {
    this.ownKey = null
    const invite = inviteIn(await this.phone(['invite']))
    const { now } = await this.agentFile()
    const ask = now === KIT_DEFAULT && !(await mayBeOperator.said(this.host))
    if (invite) {
      const { code, text } = await this.phone(['bot', 'status'])
      const bot =
        code === 0
          ? { address: partIn(invite, 'a'), voice: canTalk(text) }
          : undefined
      return { state: 'here', text: nameIn(invite), ask, bot }
    }
    return { state: ask ? 'ask' : 'none', text: '' }
  }

  /** The invite of the agent on this Mac, made first if there is none. The
   * first who joins it owns the agent: it goes to the app and is not shown. */
  private async invite(name: string): Promise<AgentConnectResult> {
    let invite = inviteIn(await this.phone(['invite']))
    if (!invite) {
      this.link = null
      const { path, said } = await this.makeOperator()
      if (path === null) return failed(said)
      const setup = ['setup', `--name=${name}`, `--relay=${RELAY}`]
      const made = await this.phone(setup, 5)
      invite = inviteIn(made)
      if (!invite) return failed(made.text)
    } else if ((await this.phone(['bot', 'status'])).code === 0) {
      // one process holds the agent's account: its bot, which answers a join
      this.link = null
      return { state: 'join', text: invite, name: nameIn(invite) }
    }
    if (!this.link || this.link.bad) {
      const ran = this.phone(['link', '--timeout=120'], 3)
      const link = { ran, bad: false }
      ran.then(({ code }) => (link.bad = code !== 0))
      this.link = link
    }
    return { state: 'join', text: invite, name: nameIn(invite) }
  }

  private async finish(): Promise<AgentConnectResult> {
    // its bot was running already, and nobody says here whether this profile
    // is its owner, the one it lets ring
    if (!this.link) return { state: 'write', text: '' }
    const linked = await this.link.ran
    if (linked.code === NOBODY_JOINED) return { state: 'late', text: '' }
    if (linked.code !== 0) return failed(linked.text)
    const { code, text } = await this.phone(['bot', 'install'], 10)
    if (code !== 0) return failed(text)
    // it exits 0 with no voice too, and so does `link` for one who may not ring
    const canRing = linked.text.includes('now the OWNER') && canTalk(text)
    return { state: canRing ? 'ring' : 'write', text: '' }
  }

  /** The agent, in a window of its own. The Operator's runs in its folder, made
   * each time: `session start` refuses without it, and then Claude asks them to
   * trust that folder, not all of their home. */
  private async open(): Promise<AgentConnectResult> {
    const operator = (await this.agentFile()).now?.includes(
      `\n  directory: ${OPERATOR_FOLDER}\n`
    )
    const { code, text } = await this.terminal.open([
      ...(operator
        ? [`mkdir -p ${OPERATOR_FOLDER} && cd ${OPERATOR_FOLDER}`]
        : []),
      `session start ${AGENT}`,
    ])
    return code === 0 ? { state: 'opened', text } : failed(text)
  }
}
