// fm: step 3 of "Set up your agent". Session Kit's sessionphone makes the
// agent's account, the app joins its invite, and the agent's bot starts. No
// electron in here, so that the tests can run it
// (packages/shared/tests/fmAgentConnect.js).
import { readFile, writeFile } from 'fs/promises'
import { join } from 'path'

import { ourRelays } from '@deltachat-desktop/shared/fmRelays.js'

import { mayBeOperator, openInTerminal, run, shellEnv } from './agent_setup.js'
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

/** `sessionphone link`, when nobody joined in time */
const NOBODY_JOINED = 124

/** the invite, out of whatever else `invite` or `setup` printed */
const inviteIn = ({ code, text }: Ran) =>
  code === 0
    ? text.match(/^(?:INVITE: )?((?:https|openpgp4fpr):\S+)$/im)?.[1]
    : undefined

const nameIn = (invite: string) =>
  new URLSearchParams(invite.replace(/^[^&]*/, '')).get('n') ?? ''

/** Its words, for the page. A failed `setup` prints the invite too, and a
 * person may show this text to whoever helps them: its secret stays here. */
const failed = (text: string): AgentConnectResult => ({
  state: 'failed',
  text: text.replace(/\S+&s=\S+/g, '…'),
})

const saysYes = (text: string, line: 'hearing' | 'speaking') =>
  new RegExp(`^${line}: +yes\\b`, 'm').test(text)

export class AgentConnect {
  /** The agent's side of the handshake; null when its bot answers the join.
   * One that ended well is kept: if the bot then does not start, "Try again"
   * goes on from there. */
  private link: { ran: Promise<Ran>; bad: boolean } | null = null
  /** a page closed and opened again asks for the same end twice */
  private finishing: Promise<AgentConnectResult> | null = null

  constructor(private readonly host: AgentSetupHost) {}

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
        await mayBeOperator.say(this.host)
        return { state: 'none', text: '' }
      case 'sign-in':
        return this.terminal('claude')
      case 'start':
        return this.start()
    }
  }

  private async kit(tool: string, args: string[], minutes = 2): Promise<Ran> {
    // `bot install` keeps every DC_ setting it is started with, and the app
    // has some of its own that mean something else. DC_SAY: a message's mail
    // names the command that answers it, by its full path if not told
    // otherwise, and the Operator may run only the bare one unasked.
    const env = Object.entries(await shellEnv(this.host.shell)).filter(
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

  /** the file of the agent's seat, where `session start` looks for it */
  private async agentFile() {
    const { code, text } = await this.kit('session', [
      'path',
      'agent',
      '--config',
    ])
    const folder = text.match(/^\/[^:\n]*$/gm)?.pop()
    if (code !== 0 || !folder) return { path: null, said: text, now: null }
    const path = join(folder, `${AGENT}.md`)
    const now = await readFile(path, 'utf8').catch(() => null)
    return { path, said: '', now }
  }

  /** Makes that agent the Operator: only where the file is the kit's own, and
   * the app put the kit there itself or the person said yes. */
  private async makeOperator() {
    const { path, said, now } = await this.agentFile()
    if (path === null) return { path, said, now }
    const may = await mayBeOperator.said(this.host)
    if (now !== KIT_DEFAULT || !may) return { path, said, now }
    try {
      await writeFile(path, OPERATOR)
    } catch (error) {
      return { path: null, said: String(error), now }
    }
    return { path, said, now: OPERATOR }
  }

  private async start(): Promise<AgentConnectResult> {
    const { path, said } = await this.makeOperator()
    if (path === null) return failed(said)
    return this.terminal(`session start ${AGENT}`)
  }

  private async look(): Promise<AgentConnectResult> {
    const invite = inviteIn(await this.phone(['invite']))
    if (invite) return { state: 'here', text: nameIn(invite) }
    const { now } = await this.agentFile()
    const ask = now === KIT_DEFAULT && !(await mayBeOperator.said(this.host))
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
    // its bot was running already
    if (!this.link) return { state: 'write', text: '' }
    const linked = await this.link.ran
    if (linked.code === NOBODY_JOINED) return { state: 'late', text: '' }
    if (linked.code !== 0) return failed(linked.text)
    const { code, text } = await this.phone(['bot', 'install'], 10)
    if (code !== 0) return failed(text)
    // it exits 0 with no voice too, and so does `link` for one who may not ring
    const canRing =
      linked.text.includes('now the OWNER') &&
      saysYes(text, 'hearing') &&
      saysYes(text, 'speaking')
    return { state: canRing ? 'ring' : 'write', text: '' }
  }

  /** A command that needs the person, in a window of its own. The Operator's
   * run in its folder, made each time: `session start` refuses without it, and
   * then Claude asks them to trust that folder, not all of their home. */
  private async terminal(command: string): Promise<AgentConnectResult> {
    const file = `${command.replaceAll(' ', '-')}.command`
    const operator = (await this.agentFile()).now?.includes(
      `\n  directory: ${OPERATOR_FOLDER}\n`
    )
    const { code, text } = await openInTerminal(this.host, file, [
      ...(operator
        ? [`mkdir -p ${OPERATOR_FOLDER} && cd ${OPERATOR_FOLDER}`]
        : []),
      command,
    ])
    return code === 0 ? { state: 'opened', text } : failed(text)
  }
}
