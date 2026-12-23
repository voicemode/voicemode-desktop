// fm: "Set up your agent". Session Kit's own installer does the installing:
// this fetches it, shows its plan, opens it in Terminal, and asks it whether
// anything is still missing. No electron in here, so that the tests can run it
// (packages/shared/tests/fmAgentSetup.js).
import { spawn, type ChildProcess } from 'child_process'
import { access, mkdir, readFile, rm, writeFile } from 'fs/promises'
import { join } from 'path'

import type {
  AgentSetupAction,
  AgentSetupResult,
} from '@deltachat-desktop/shared/agentSetup.js'

export const INSTALLER_URL = 'https://sessionkit.ai/install.sh'

/** the installer's exit code when the person answered no */
const DECLINED = 4
const PATH_MARK = '__voicemode_path__'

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
 * the PATH as it is.
 */
export async function shellEnv(
  shell = process.env.SHELL ?? '/bin/zsh'
): Promise<NodeJS.ProcessEnv> {
  const ask = `printf '%s' ${PATH_MARK} "$PATH" ${PATH_MARK}`
  const { text } = await run(shell, ['-ilc', ask], process.env, 8000)
  const path = text.split(PATH_MARK)[1]
  return path ? { ...process.env, PATH: path } : process.env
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

/** Runs these lines in a new Terminal window. */
export async function openInTerminal(
  host: AgentSetupHost,
  file: string,
  lines: string[]
): Promise<Ran> {
  const command = join(host.dir, file)
  await mkdir(host.dir, { recursive: true })
  await rm(command, { force: true })
  await writeFile(command, ['#!/bin/bash', ...lines, ''].join('\n'), {
    mode: 0o700,
  })
  // by name: a .command file can belong to another terminal on their Mac
  const args = ['-a', 'Terminal', command]
  return run(host.open ?? '/usr/bin/open', args, process.env, 30_000)
}

export class AgentSetup {
  private readonly script: string
  private readonly codeFile: string

  constructor(private readonly host: AgentSetupHost) {
    this.script = join(host.dir, 'install.sh')
    this.codeFile = join(host.dir, 'install.exit')
  }

  async act(action: AgentSetupAction, voice: boolean) {
    if (!this.host.supported) return { state: 'unsupported', text: '' } as const
    switch (action) {
      case 'check':
        return this.check(voice)
      case 'install':
        return this.install(voice)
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
    if (plan.code !== 0) return { state: 'refused', text: plan.text }
    const ready = await this.nothingMissing(voice)
    return { state: ready ? 'ready' : 'plan', text: plan.text }
  }

  /** Runs the bytes `check` saved, in Terminal: Homebrew asks for the Mac's
   * password, and we never ask for that in a window of ours. */
  private async install(voice: boolean): Promise<AgentSetupResult> {
    await rm(this.codeFile, { force: true })
    const env = await shellEnv(this.host.shell)
    const had = await run('session', ['path', 'agent', '--config'], env, 30_000)
    // no such command: the kit is not on this Mac yet
    if (had.text.includes('ENOENT')) await mayBeOperator.say(this.host)
    const { code, text } = await openInTerminal(this.host, 'install.command', [
      `/bin/bash ${quoted(this.script)}${voice ? '' : ' --no-speech'}`,
      `echo $? > ${quoted(this.codeFile)}`,
    ])
    return { state: code === 0 ? 'waiting' : 'stopped', text }
  }

  private async code(): Promise<number | null> {
    const text = await readFile(this.codeFile, 'utf8').catch(() => '')
    return /^\d+\n$/.test(text) ? Number(text) : null
  }

  private async ended(): Promise<AgentSetupResult> {
    const ended = (await this.code()) !== null
    return { state: ended ? 'stopped' : 'waiting', text: '' }
  }

  /** The installer says whether anything is missing. A closed window leaves no
   * exit code, and a code of 0 can leave steps for the person, so the code
   * only picks the words. */
  private async verify(voice: boolean): Promise<AgentSetupResult> {
    if (await this.nothingMissing(voice)) return { state: 'ready', text: '' }
    const code = await this.code()
    if (code === null) return { state: 'waiting', text: '' }
    return { state: code === DECLINED ? 'declined' : 'stopped', text: '' }
  }
}

/** Where the app keeps the installer it fetched. */
export const agentSetupDir = (userData: string) => join(userData, 'agent-setup')
