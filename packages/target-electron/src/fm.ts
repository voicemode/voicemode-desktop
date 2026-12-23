// fm: VoiceMode, our build of Delta Chat desktop (build/fm-variant.js).
// VoiceMode runs beside stock Delta Chat and never touches its data, links or
// ids: we are good citizens. Every place that differs asks this one function.
import { app } from 'electron'

/** True in the VoiceMode build: fm-variant.js sets its productName. */
export function isVoiceModeBuild(): boolean {
  return app.getName() === 'VoiceMode'
}
