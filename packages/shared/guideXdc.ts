/**
 * The guide the app carries: static/xdcs/guide.xdc, the guide repo's
 * `make xdc`.
 *
 * A chat's guide is the newest webxdc message in it whose file is, byte for
 * byte, the bundled one. So another device finds the one this device sent,
 * and a new bundle in an app update is sent once more.
 */
export type GuideCandidate = {
  id: number
  size: number
  /** the file's bytes, or null when it cannot be read */
  bytes: () => Promise<Uint8Array | null>
}

/**
 * The id of the guide among `candidates`, which come oldest first as the core
 * lists a chat's media, or null. A candidate's bytes are read only when its
 * size is the bundle's.
 */
export async function pickGuide(
  candidates: GuideCandidate[],
  bundled: Uint8Array
): Promise<number | null> {
  for (const candidate of [...candidates].reverse()) {
    if (candidate.size !== bundled.length) {
      continue
    }
    const bytes = await candidate.bytes()
    if (
      bytes !== null &&
      bytes.length === bundled.length &&
      bytes.every((byte, i) => byte === bundled[i])
    ) {
      return candidate.id
    }
  }
  return null
}

/**
 * Runs `task` once every earlier task of the same key has ended, so two
 * opens of one chat's guide cannot both find none and both send.
 * `queue` holds, for each key, the end of the last task it was given.
 */
export function oneAtATime<T>(
  queue: Map<string, Promise<void>>,
  key: string,
  task: () => Promise<T>
): Promise<T> {
  const result = (queue.get(key) ?? Promise.resolve()).then(task)
  const ended = result.then(
    () => {},
    () => {}
  )
  queue.set(key, ended)
  ended.then(() => {
    if (queue.get(key) === ended) {
      queue.delete(key)
    }
  })
  return result
}
