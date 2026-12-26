// fm: invites at our own address, i.voicemode.dev.
// The core writes and reads invites at Delta Chat's address alone, and we leave
// the core as it is: what a person taps, pastes or scans is turned into Delta's
// before the core sees it, and what a person shares can be turned into ours.

/** The scheme the invite page's button opens, on every platform. Never
 * openpgp4fpr: that is Delta Chat's (src/open_url.ts). */
export const fmInviteScheme = 'dev.voicemode.app.deeplink'
export const fmInviteAddress = 'https://i.voicemode.dev/#'
const CORE_ADDRESS = 'https://i.delta.chat/#'

/** On since the page answers at our address. A person without the app lands
 * on Delta Chat's page otherwise, and gets their app. */
const SHARE_OURS: boolean = true

// a browser may hand the page's button on with its # as %23
const OURS =
  /^(?:https:\/\/i\.voicemode\.dev\/?|dev\.voicemode\.app\.deeplink:\/\/invite\/?)(?:#|%23)/i

/** An invite at our address, or from our page's button, as the core reads it;
 * any other text as it is. */
export function toCoreInvite(url: string): string {
  return url.replace(OURS, () => CORE_ADDRESS)
}

/** The core's invite link, as a person shares it. */
export function toSharedInvite(link: string, ours = SHARE_OURS): string {
  return ours && link.startsWith(CORE_ADDRESS)
    ? fmInviteAddress + link.slice(CORE_ADDRESS.length)
    : link
}
