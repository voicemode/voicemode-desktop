// fm: "Set up your agent": what the page and the main process say to each
// other. The work is in target-electron/src: agent_setup.ts, agent_connect.ts.

/** check: fetch Session Kit's installer and show its plan. install: open it in
 * Terminal. ended: did that window write its exit code? verify: is anything
 * still missing? */
export type AgentSetupAction = 'check' | 'install' | 'ended' | 'verify'

export type AgentSetupState =
  /** this Mac or this build can't: the kit needs a Mac with Apple silicon */
  | 'unsupported'
  /** the installer could not be fetched */
  | 'offline'
  /** something is missing; `text` is the installer's plan */
  | 'plan'
  /** the installer will not run here; `text` says why */
  | 'refused'
  /** the installer is open in Terminal, or its window was closed */
  | 'waiting'
  /** the person answered no */
  | 'declined'
  /** it ended, and something is still missing */
  | 'stopped'
  /** nothing is missing */
  | 'ready'

export type AgentSetupResult = { state: AgentSetupState; text: string }

/** look: is an agent set up on this Mac? invite: make one if not, and get its
 * invite. finish: once the app joined, start its bot. operator: yes, the kit's
 * agent may become the Operator. sign-in, start: `claude` and `session start`,
 * in Terminal. */
export type AgentConnectAction =
  | 'look'
  | 'operator'
  | 'invite'
  | 'finish'
  | 'sign-in'
  | 'start'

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

export type AgentConnectResult = {
  state: AgentConnectState
  text: string
  /** with `join`: the agent's name */
  name?: string
}
