//@ts-check
// VoiceMode, our build of Delta Chat desktop, marked as ours.
//
// All of the variant lives here, plus one call at the end of
// gen-electron-builder-config.js, so pulling upstream stays cheap. It is off
// unless FM_VARIANT is set, so an upstream build is unchanged.
//
// What it changes: the app id, the product and display names, the version
// suffix, the icon and the Linux package, so VoiceMode installs beside stock
// Delta Chat and never looks like it. At run time src/fm.ts tells the build
// apart, and VoiceMode keeps its own data dir, so both apps run at once.
import { existsSync, readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

export const FM_APP_ID = 'dev.voicemode.mac'
export const FM_DISPLAY_NAME = 'VoiceMode'
// no space: electron derives file names and the userData dir from it.
// src/themes.ts tells the VoiceMode build apart by this name.
export const FM_PRODUCT_NAME = 'VoiceMode'
// the Linux command, package, desktop file and window class: all one name, or
// a dock can't tell which launcher the window belongs to
export const FM_LINUX_NAME = 'voicemode-desktop'
const FM_ABOUT = 'Private messenger with calls, end-to-end encrypted'
const FM_HOME = 'https://voicemode.dev'
// our own version, and the build: raise the build for each app we give out, and
// never lower it. Two files people can download must not share a version.
// Our first ones were 2.69.1-fm.1 to 2.69.1-fm.8, above 1.0.0: so macOS and
// Linux are told below that this one is newer
const { version: FM_VERSION, build: FM_BUILD } = JSON.parse(
  readFileSync(join(__dirname, 'fm/release.json'), { encoding: 'utf-8' })
)
export const FM_SCHEME = 'dev.voicemode.app.deeplink'
// Delta's marks, which our build never shows (src/tray.ts): not in the package
const FM_LEAVE_OUT = [
  '!html-dist/images/deltachat.*',
  '!html-dist/images/tray/deltachat*',
  '!html-dist/images/tray/tray-icon-mac*',
]

/**
 * @param {any} build the electron-builder configuration, changed in place
 * @param {NodeJS.ProcessEnv} env
 */
export function applyFmVariant(build, env) {
  if (!env.FM_VARIANT) return
  build.appId = FM_APP_ID
  // Get Info's line; without it electron-builder writes package.json's author,
  // Delta Chat Developers
  build.copyright = `Copyright © ${new Date().getFullYear()} VoiceMode Pty Ltd, merlinux GmbH and contributors`
  build.extraMetadata.name = FM_LINUX_NAME
  build.extraMetadata.productName = FM_PRODUCT_NAME
  build.extraMetadata.desktopName = `${FM_LINUX_NAME}.desktop`
  // a deb's Homepage, Maintainer and Vendor come from these three
  build.extraMetadata.description = FM_ABOUT
  build.extraMetadata.homepage = FM_HOME
  build.extraMetadata.author = {
    name: 'VoiceMode Pty Ltd',
    email: 'hello@voicemode.dev', // supportAddress in packages/shared
  }
  build.extraMetadata.version = FM_VERSION
  build.mac.appId = FM_APP_ID
  // CFBundleVersion. With two copies on a Mac (an old .dmg still open), macOS
  // gives our links to the one with the higher number here, and it read our
  // first ones as 2.69.1
  build.mac.bundleVersion = String(FM_BUILD)
  // Delta Chat's link schemes (openpgp4fpr, dcaccount, dclogin, mailto) and
  // its .xdc files stay Delta's: VoiceMode claims none of them, so macOS
  // never hands Delta's links or files to VoiceMode (src/open_url.ts too).
  // Ours is the one the invite page's button opens (packages/shared/fmInvite.ts)
  build.protocols = [
    { name: 'VoiceMode invite', role: 'Viewer', schemes: [FM_SCHEME] },
  ]
  delete build.fileAssociations
  // right after '**/*': the packer reads each run of patterns by itself, so
  // one that stands after an object in the list keeps nothing out
  for (const list of [build.files, build.mac.files, build.linux.files]) {
    list.splice(1, 0, ...FM_LEAVE_OUT)
  }
  // signed with our team and ids, never Delta's (8Y86453UA8, chat.delta.*):
  // F5J9HV74S7 is VoiceMode Pty Ltd. A sandboxed (mas) build then keeps its data in ~/Library/Containers/dev.voicemode.mac
  build.mac.entitlements = 'build/fm/entitlements.mac.plist'
  build.mac.entitlementsInherit = 'build/fm/entitlements.mac.plist'
  build.mas.entitlements = 'build/fm/entitlements.mas.plist'
  // a store (sandboxed) build moves only VoiceMode's own folder into its
  // container, never Delta's (Delta's container-migration.plist moves
  // ${ApplicationSupport}/DeltaChat)
  build.mas.extraResources = [
    {
      from: 'build/fm/container-migration.plist',
      to: 'container-migration.plist',
    },
  ]
  if (env.FM_MAC_PROVISIONING_PROFILE) {
    build.mac.provisioningProfile = env.FM_MAC_PROVISIONING_PROFILE
  } else {
    delete build.mac.provisioningProfile // Delta's, never ours
  }
  build.mac.extendInfo.CFBundleDisplayName = FM_DISPLAY_NAME
  build.mac.extendInfo.NSMicrophoneUsageDescription =
    'For calls and voice messages'
  // asked at the first call, right over the microphone's. Without a reason of
  // ours macOS says that the app will "collect data from devices on your
  // networks". A call works with a no, too
  build.mac.extendInfo.NSLocalNetworkUsageDescription =
    'So a call can go straight to someone on the same network as you'
  // macOS shows it at the first call, before anybody scans anything
  build.mac.extendInfo.NSCameraUsageDescription =
    'For video calls and scanning QR codes'
  // a local build is ad-hoc signed and never notarized: without Apple's
  // keys the notarize hook fails the pack
  if (!env.appleApiKey) {
    delete build.afterSign
  }
  const icon = 'build/fm/icon-mac.icns'
  if (existsSync(join(__dirname, 'fm/icon-mac.icns'))) {
    build.mac.icon = icon
    build.linux.icon = icon // Linux takes its sizes out of the Mac's, as Delta's
  }
  Object.assign(build.linux, {
    // Delta's "Communication" is no registered category: some menus then file
    // the app under Other
    category: 'Network;InstantMessaging;Chat;',
    synopsis: FM_ABOUT,
    description: `${FM_ABOUT} (${FM_HOME})`,
  })
  Object.assign(build.linux.desktop.entry, {
    Name: FM_DISPLAY_NAME,
    Comment: FM_ABOUT,
    Keywords: 'voicemode;voice;call;chat;messaging;messenger;privacy;',
    StartupWMClass: FM_LINUX_NAME,
  })
  build.deb.packageName = FM_LINUX_NAME
  // the epoch: a deb of 1:1.0.0 is above our first ones, 2.69.1-fm.N, which
  // apt would otherwise keep. It can never go down or away again
  build.deb.fpm = [
    ...(build.deb.fpm ?? []),
    ...['--epoch', '1'],
    // 1:1.0.0-9: without the build, two debs of one version are the same to apt
    ...['--iteration', String(FM_BUILD)],
  ]
  // Two packages of Ubuntu 24.04 call themselves libasound2. Where neither is
  // installed apt can take the OSS one, and Electron then won't start: it lacks
  // a function Chromium calls. Only the real one gives a version.
  build.deb.depends = build.deb.depends.map((/** @type {string} */ name) =>
    name === 'libasound2' ? 'libasound2 (>= 1.0.17)' : name
  )
}
