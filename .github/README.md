# VoiceMode for Mac and Linux

This is the source of the [VoiceMode](https://voicemode.dev) app: Delta Chat Desktop, changed by VoiceMode since December 2026. Delta Chat is (c) merlinux GmbH and contributors. It and our changes are under the GPL, version 3 or later: see [LICENSE](../LICENSE).

What makes it ours is in `packages/target-electron/build/fm-variant.js`, and the lines marked `fm:` in the code.

## Build it

You need Node 22 or later and pnpm (`npm i -g pnpm`).

```sh
pnpm install
cd packages/target-electron
FM_VARIANT=1 pnpm pack:generate_config
NODE_ENV=production pnpm build
pnpm pack:patch-node-modules
```

Then, on a Mac with Apple silicon:

```sh
pnpm exec electron-builder --config ./electron-builder.json5 --mac dmg --arm64 -c.mac.identity=- -c.mac.hardenedRuntime=false
```

The last two options sign the app for your own Mac. Without them, and without an Apple certificate, macOS stops it as it starts.

On Linux:

```sh
pnpm exec electron-builder --config ./electron-builder.json5 --linux AppImage deb --x64
```

The app is in `packages/target-electron/dist`. For more, see [Delta Chat's README](../README.md). Questions: hello@voicemode.dev.
