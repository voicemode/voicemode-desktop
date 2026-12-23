// fm: Delta Chat's logo in the pictures the core makes. We leave the core as it
// is, and take the logo out on our side.

/** A code as the core draws it, without the logo. The core lays the logo over
 * the middle as the picture's last group; the code beneath it is whole. */
export function withoutLogo(svg: string): string {
  return svg.replace(
    /<g\s+transform="translate\([^)]*\) scale\(2\)"[^]*(?=<\/svg>)/,
    ''
  )
}

/** The core's first message to a new profile: a photograph with the logo in it.
 * A label sent with no message counts as sent, so the core leaves it out. */
export const coreWelcomeImage = 'core-welcome-image'
