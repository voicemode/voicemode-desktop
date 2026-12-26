// fm: VoiceMode, our build of Delta Chat desktop (build/fm-variant.js).
// VoiceMode runs beside stock Delta Chat and never touches its data, links or
// ids: we are good citizens. Every place that differs asks this one function.
import { app } from 'electron'

/** True in the VoiceMode build: fm-variant.js sets its productName. */
export function isVoiceModeBuild(): boolean {
  return app.getName() === 'VoiceMode'
}

/** True in an app that people get. A build made for a test (bin/build.js) and
 * one that is run from the source keep the switches a developer needs. */
export function isGivenOut(): boolean {
  return app.isPackaged && !process.env.FM_TEST_BUILD
}
