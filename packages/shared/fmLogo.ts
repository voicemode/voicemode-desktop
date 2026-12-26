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

/** The core's card for an invite (the name, the picture, a code of 400) with
 * the code of another link in it: `code` as createQrSvg draws it, of 416. The
 * card's last group is Delta Chat's address and logo, and stays out; it stands
 * lower under a long name. A card or a code that is drawn otherwise gives
 * undefined. */
export function cardWithCode(card: string, code: string): string | undefined {
  const drawn =
    /<path\s+style="fill:#000000" d="([^"]+)" transform="scale\(([\d.]+)\)" \/>/
  const [, path, scale] = drawn.exec(code) ?? []
  if (!path || !drawn.test(card)) return undefined
  return card
    .replace(
      drawn,
      `<path style="fill:#000000" d="${path}" transform="scale(${(Number(scale) * 400) / 416})" />`
    )
    .replace(/<g\s+transform="translate\(158\.5,[\d.]+\)"[^]*(?=<\/svg>)/, '')
}

/** The core's first message to a new profile: a photograph with the logo in it.
 * A label sent with no message counts as sent, so the core leaves it out. */
export const coreWelcomeImage = 'core-welcome-image'
