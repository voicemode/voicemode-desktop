// fm: the card above the chats of a new profile: somebody to ring. The person's
// own agent, the Operator, on a Mac that can run one, or Polly, an agent of ours
// that answers at once and only says back what it hears. The app sends nothing
// before a press. The card is in frontend/src/components/FirstFriend.

/** The one switch: whom a Mac that can run both is shown first. */
export const firstCard: 'operator' | 'polly' = 'operator'

/** Polly's name on the card. The same one stands in its own profile and at the end
 * of its invite: change all three together. */
export const firstFriendName = 'Polly'

/** The colour the core gives its key, so the card shows the chat's picture. */
export const firstFriendColor = '#008528'

const KEY = '5AE7D60D2C1449E5D9A006C216AB643FBCF80883'

/** Its invite when this version was made. */
export const firstFriendInvite = `https://i.delta.chat/#${KEY}&v=3&i=NjO0VmRXvRGWB7mSMAWdF7Nq&s=wPomTq8xZsRA_oX5J_KhFDcb&a=mjh2v0f60%40chat.voicemode.dev&n=Polly`

/** Its invite today, `{"invite": "..."}`: asked for at the press. The codes in
 * an invite can change with the agent's machine; its key does not. */
export const firstFriendInviteUrl = 'https://voicemode.dev/demo-invite.json'

/** Today's invite out of the site's answer, or the one we were made with. Only
 * an invite to the same key counts: whoever holds the site can't put another in
 * our agent's place. */
export function pickFirstFriendInvite(answer: string | null): string {
  try {
    const invite = JSON.parse(answer ?? '').invite as unknown
    const parts =
      typeof invite === 'string'
        ? invite.match(
            /^(?:OPENPGP4FPR:([0-9A-F]{40})#|https:\/\/i\.delta\.chat\/#([0-9A-F]{40})&)([^\s#]+)$/i
          )
        : null
    if (parts && (parts[1] ?? parts[2]).toUpperCase() === KEY) {
      const codes = new URLSearchParams(parts[3])
      const person = !['g', 'x', 'b'].some(group => codes.has(group))
      if (person && ['i', 's', 'a'].every(code => codes.get(code))) {
        return parts[0]
      }
    }
  } catch {
    // not JSON: the site is down, or has no such page
  }
  return firstFriendInvite
}

/** What a profile keeps, under `firstFriendKey` in its own configuration: made
 * with this app, or sent here by our iPhone app's "Show the Code"; rung Polly
 * once; Session Kit is installed, and no agent connected yet; or its own
 * agent, by name, never answered when it was connected. Nothing: there is no
 * card. */
export type FirstFriendKept =
  | 'new'
  | 'called'
  | 'installed'
  | `late:${string}`
  | null
export const firstFriendKey = 'ui.fm.first_friend'

/** operator: set up your own agent. installed: now connect it. late: it did not
 * answer, try again. call: Polly. own: Polly was rung, now one of your own. */
export type FirstFriendCard = 'operator' | 'installed' | 'late' | 'call' | 'own'

export function firstFriendCard(
  kept: string | null,
  canSetUpAgent: boolean,
  first = firstCard
): FirstFriendCard | null {
  if (kept === 'new') {
    return canSetUpAgent && first === 'operator' ? 'operator' : 'call'
  }
  if (!canSetUpAgent) return null
  if (kept === 'called') return 'own'
  if (kept === 'installed') return 'installed'
  return kept?.startsWith('late:') ? 'late' : null
}

export const lateAgentName = (kept: string | null): string =>
  kept?.slice('late:'.length) ?? ''
