// fm: "Set up your agent": what the page and the main process say to each
// other. The work is in target-electron/src: agent_setup.ts, agent_connect.ts.

/** check: fetch Session Kit's installer and show its plan. install: open it in
 * Terminal. window: bring that window to the front. ended: is it still at work
 * there? verify: is anything still missing? */
export type AgentSetupAction =
  | 'check'
  | 'install'
  | 'window'
  | 'ended'
  | 'verify'

export type AgentSetupState =
  /** this Mac or this build can't: the kit needs a Mac with Apple silicon */
  | 'unsupported'
  /** the installer could not be fetched */
  | 'offline'
  /** something is missing; `text` is the installer's plan */
  | 'plan'
  /** the installer will not run here; `text` says why */
  | 'refused'
  /** its plan took too long to make */
  | 'slow'
  /** the installer is open in Terminal */
  | 'waiting'
  /** its window was closed before the end */
  | 'closed'
  /** the person answered no */
  | 'declined'
  /** it ended, and something is still missing */
  | 'stopped'
  /** nothing is missing */
  | 'ready'

export type AgentSetupResult = { state: AgentSetupState; text: string }

/** look: is an agent set up on this Mac? invite: make one if not, and get its
 * invite. finish: once the app joined, start its bot. operator: yes, the kit's
 * agent may become the Operator. stand: is it running, and does it hear? start:
 * `session start`, in Terminal. window: bring that window to the front. */
export type AgentConnectAction =
  | 'look'
  | 'operator'
  | 'invite'
  | 'finish'
  | 'stand'
  | 'start'
  | 'window'

export type AgentConnectState =
  /** no agent here yet: give it a name */
  | 'none'
  /** the same, but this person had the kit before: may its agent change? */
  | 'ask'
  /** there is one; `text` is its name */
  | 'here'
  /** `text` is the invite, for the app to join */
  | 'join'
  /** connected, and it can hear and speak on a call */
  | 'ring'
  /** connected, by text */
  | 'write'
  /** the two sides did not meet in time */
  | 'late'
  /** `text` says why */
  | 'failed'
  /** the Terminal window is open */
  | 'opened'
  /** nobody hears the agent's box, and the window we open for it is not there */
  | 'idle'
  /** nobody hears yet, and its window is there (Claude is starting, or asks) or
   * on its way */
  | 'starting'
  /** an agent hears */
  | 'hears'

export type AgentConnectResult = {
  state: AgentConnectState
  text: string
  /** with `join`: the agent's name */
  name?: string
  /** with `here`: its file is the kit's own still; may it be the Operator? */
  ask?: boolean
  /** with `here`, once its bot runs: its address, and whether it can hear and
   * speak on a call */
  bot?: { address: string; voice: boolean }
  /** with `idle` and `hears`: Claude says that nobody is signed in */
  signedOut?: boolean
  /** with `starting` and `hears`: the window we opened for it is there */
  window?: boolean
}

/** What the page shows once the agent is connected */
export type AgentStep = {
  at: 'start' | 'starting' | 'signed-out' | 'ready'
  /** with `starting`: when "Start Your Agent" was pressed, until its window is
   * seen */
  pressed?: number
  /** with `start`: it was pressed, and no window came */
  missed?: boolean
  /** with `start`: Claude will ask them to sign in first */
  signedOut?: boolean
  /** its window is there to be shown */
  window?: boolean
}

/** Terminal needs some seconds before the window can be seen. Until then it is
 * on its way, and nobody may open another: that would be a second agent. */
export const WINDOW_COMES_MS = 10_000

/** The page keeps nothing but the press, to say that no window came of it:
 * where the agent stands, the Mac says at every look. `asked` is when it was
 * asked: one asked before the press knows nothing of it. */
export function agentStep(
  was: AgentStep | null,
  saw: AgentConnectResult,
  asked: number
): AgentStep | null {
  switch (saw.state) {
    case 'hears':
      return { at: saw.signedOut ? 'signed-out' : 'ready', window: saw.window }
    case 'starting':
      return {
        at: 'starting',
        window: saw.window,
        pressed: saw.window ? undefined : was?.pressed,
      }
    case 'idle': {
      const { pressed } = was ?? {}
      if (pressed !== undefined && asked <= pressed) return was
      const missed = pressed !== undefined || was?.missed
      return { at: 'start', missed, signedOut: saw.signedOut }
    }
    default:
      return was
  }
}
