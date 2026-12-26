// fm: "Set up your agent". Session Kit's own installer does the installing:
// this fetches it, shows its plan, opens it in Terminal, and asks it whether
// anything is still missing. No electron in here, so that the tests can run it
// (packages/shared/tests/fmAgentSetup.js).
import { spawn, type ChildProcess } from 'child_process'
import { access, mkdir, readFile, rm, writeFile } from 'fs/promises'
import { join } from 'path'

import { WINDOW_COMES_MS } from '@deltachat-desktop/shared/agentSetup.js'

import type {
  AgentSetupAction,
  AgentSetupResult,
} from '@deltachat-desktop/shared/agentSetup.js'

export const INSTALLER_URL = 'https://sessionkit.ai/install.sh'

/** the installer's exit code when the person answered no */
const DECLINED = 4
const MARK = '__voicemode_env__'

export type Ran = { code: number | null; text: string }

export type AgentSetupHost = {
  /** a folder of the app's own data */
  dir: string
  /** a Mac with Apple silicon */
  supported: boolean
  fetchText: (url: string) => Promise<string>
  /** tests give their own; else the person's login shell */
  shell?: string
  /** tests give their own; else macOS's `open` */
  open?: string
}

/** what still runs when the app quits: sessionphone's `link` would hold the
 * agent's account for minutes more */
const children = new Set<ChildProcess>()
process.on('exit', () => children.forEach(child => child.kill()))

export function run(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeout: number
): Promise<Ran> {
  return new Promise(resolve => {
    const child = spawn(command, args, {
      env,
      timeout,
      killSignal: 'SIGKILL',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    children.add(child)
    const end = (code: number | null, text: string) => {
      children.delete(child)
      resolve({ code, text })
    }
    let text = ''
    child.stdout.setEncoding('utf8').on('data', part => (text += part))
    child.stderr.setEncoding('utf8').on('data', part => (text += part))
    child.on('error', error => end(null, error.message))
    child.on('close', code => end(code, text))
    // A job that a login file leaves running holds these pipes, and then there
    // is no `close`: take what was said soon after the end, and let them go.
    child.on('exit', code =>
      setTimeout(() => {
        end(code, text)
        child.stdout.destroy()
        child.stderr.destroy()
      }, 200)
    )
  })
}

/** The page of a network's sign-in, or half a download, is not the installer:
 * it starts as a bash script and its last line calls main. */
export function isInstaller(text: string): boolean {
  return /^#!.*\bbash\n/.test(text) && /\nmain "\$@"\s*$/.test(text)
}

const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`

/**
 * An app opened from the Finder has a short PATH, and with it the installer
 * shows a false plan. The installer changes the shell's own files, so this is
 * asked for each run and not once. A shell that does not answer in time leaves
 * the PATH as it is. AGENTS_DIR moves the kit's agent files, and `session
 * start` in Terminal has it from the same shell files.
 */
export async function shellEnv(
  shell = process.env.SHELL ?? '/bin/zsh'
): Promise<NodeJS.ProcessEnv> {
  const ask = `printf '%s' ${MARK} "$PATH" ${MARK} "$AGENTS_DIR" ${MARK}`
  const { text } = await run(shell, ['-ilc', ask], process.env, 8000)
  const [, path, agents] = text.split(MARK)
  if (!path) return process.env
  const env = { ...process.env, PATH: path }
  return agents ? { ...env, AGENTS_DIR: agents } : env
}

/** Whether the kit's default agent may become the Operator without a question:
 * the app put the kit on this Mac itself, or the person said yes. Somebody who
 * had the kit before uses that agent already. */
export const mayBeOperator = {
  file: (host: AgentSetupHost) => join(host.dir, 'operator.yes'),
  async say(host: AgentSetupHost) {
    await mkdir(host.dir, { recursive: true })
    await writeFile(this.file(host), '')
  },
  said(host: AgentSetupHost): Promise<boolean> {
    return access(this.file(host)).then(
      () => true,
      () => false
    )
  },
}

/** A Terminal window that runs a file of ours, and is known again by it. */
export class TerminalWindow {
  private readonly file: string
  /** when it was opened, until it is seen */
  private openedAt = 0

  constructor(
    private readonly host: AgentSetupHost,
    name: string
  ) {
    this.file = join(host.dir, name)
  }

  private terminal(args: string[]): Promise<Ran> {
    // by name: a .command file can belong to another terminal on their Mac
    const open = this.host.open ?? '/usr/bin/open'
    return run(open, ['-a', 'Terminal', ...args], process.env, 30_000)
  }

  /** Runs these lines in a new window. */
  async open(lines: string[]): Promise<Ran> {
    await mkdir(this.host.dir, { recursive: true })
    await rm(this.file, { force: true })
    await writeFile(this.file, ['#!/bin/bash', ...lines, ''].join('\n'), {
      mode: 0o700,
    })
    const ran = await this.terminal([this.file])
    if (ran.code === 0) this.openedAt = Date.now()
    return ran
  }

  /** Brings it to the front. */
  show(): Promise<Ran> {
    return this.terminal([])
  }

  /** It is there for as long as its script runs. */
  async there(): Promise<boolean> {
    const pattern = this.file.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
    const ask = ['-f', pattern]
    const { code } = await run('/usr/bin/pgrep', ask, process.env, 15_000)
    // from here on, no window means that it was closed
    if (code === 0) this.openedAt = 0
    return code === 0
  }

  /** Opened a moment ago and not seen yet. */
  coming(): boolean {
    return Date.now() - this.openedAt < WINDOW_COMES_MS
  }
}

export class AgentSetup {
  private readonly script: string
  private readonly codeFile: string
  private readonly terminal: TerminalWindow
  /** two presses are one window */
  private installing: Promise<AgentSetupResult> | null = null

  constructor(private readonly host: AgentSetupHost) {
    this.script = join(host.dir, 'install.sh')
    this.codeFile = join(host.dir, 'install.exit')
    this.terminal = new TerminalWindow(host, 'install.command')
  }

  async act(action: AgentSetupAction, voice: boolean) {
    if (!this.host.supported) return { state: 'unsupported', text: '' } as const
    switch (action) {
      case 'check':
        return this.check(voice)
      case 'install':
        return (this.installing ??= this.install(voice).finally(
          () => (this.installing = null)
        ))
      case 'window':
        return this.window()
      case 'ended':
        return this.ended()
      case 'verify':
        return this.verify(voice)
    }
  }

  private async installer(flags: string[], voice: boolean): Promise<Ran> {
    const args = [this.script, ...flags, ...(voice ? [] : ['--no-speech'])]
    return run('/bin/bash', args, await shellEnv(this.host.shell), 120_000)
  }

  private async nothingMissing(voice: boolean): Promise<boolean> {
    return (await this.installer(['--check'], voice)).code === 0
  }

  private async check(voice: boolean): Promise<AgentSetupResult> {
    let script: string
    try {
      script = await this.host.fetchText(INSTALLER_URL)
    } catch (_error) {
      script = ''
    }
    if (!isInstaller(script)) return { state: 'offline', text: '' }
    await mkdir(this.host.dir, { recursive: true })
    await rm(this.codeFile, { force: true })
    await writeFile(this.script, script, { mode: 0o600 })
    const plan = await this.installer(['--dry-run'], voice)
    // out of time: Homebrew goes on with what it was fetching
    if (plan.code === null) return { state: 'slow', text: '' }
    if (plan.code !== 0) return { state: 'refused', text: plan.text }
    const ready = await this.nothingMissing(voice)
    return { state: ready ? 'ready' : 'plan', text: plan.text }
  }

  /** Runs the bytes `check` saved, in Terminal: Homebrew asks for the Mac's
   * password, and we never ask for that in a window of ours. */
  private async install(voice: boolean): Promise<AgentSetupResult> {
    // never a second installer beside the first, whatever the page showed
    if ((await this.ended()).state === 'waiting') return this.window()
    await rm(this.codeFile, { force: true })
    const env = await shellEnv(this.host.shell)
    const had = await run('session', ['path', 'agent', '--config'], env, 30_000)
    // no such command: the kit is not on this Mac yet
    if (had.text.includes('ENOENT')) await mayBeOperator.say(this.host)
    const { code, text } = await this.terminal.open([
      `/bin/bash ${quoted(this.script)}${voice ? '' : ' --no-speech'}`,
      `echo $? > ${quoted(this.codeFile)}`,
    ])
    return { state: code === 0 ? 'waiting' : 'stopped', text }
  }

  private async code(): Promise<number | null> {
    const text = await readFile(this.codeFile, 'utf8').catch(() => '')
    return /^\d+\n$/.test(text) ? Number(text) : null
  }

  private async window(): Promise<AgentSetupResult> {
    const { text } = await this.terminal.show()
    return { state: 'waiting', text }
  }

  /** Without a code and without its window, it was closed halfway. */
  private async ended(): Promise<AgentSetupResult> {
    // the window first: its script writes the code, and then it ends
    const open = (await this.terminal.there()) || this.terminal.coming()
    if ((await this.code()) !== null) return { state: 'stopped', text: '' }
    return { state: open ? 'waiting' : 'closed', text: '' }
  }

  /** The installer says whether anything is missing. A code of 0 can leave
   * steps for the person, so the code only picks the words. */
  private async verify(voice: boolean): Promise<AgentSetupResult> {
    if (await this.nothingMissing(voice)) return { state: 'ready', text: '' }
    if ((await this.code()) === DECLINED) return { state: 'declined', text: '' }
    return this.ended()
  }
}

/** Where the app keeps the installer it fetched. */
export const agentSetupDir = (userData: string) => join(userData, 'agent-setup')
