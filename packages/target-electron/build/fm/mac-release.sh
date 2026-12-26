#!/usr/bin/env bash
# From the VoiceMode.app that electron-builder made, unsigned, to a disk image
# a stranger can open: signed with our Developer ID, passed by Apple's notary,
# stapled. Run it on the Mac whose keychain holds the certificate; the app can
# be built on another.
#
#   mac-release.sh login           once: keep the notary's password in the keychain
#   mac-release.sh APP OUT         OUT/VoiceMode-VERSION-ARCH.dmg and its .sha256
#   mac-release.sh --rehearse APP OUT
#                                  the same with any certificate of our team, and
#                                  no notary: it finds what a signed app can't do
set -euo pipefail
TEAM=F5J9HV74S7
PROFILE=voicemode-notary
HERE=$(cd "$(dirname "$0")" && pwd)
ENTITLEMENTS=$HERE/entitlements.mac.plist
die() { echo "mac-release: $*" >&2; exit 1; }
say() { echo "== $*"; }

if [ "${1:-}" = login ]; then
  echo "Two things to type. The password is an app-specific one, from"
  echo "account.apple.com, Sign-In and Security, App-Specific Passwords."
  read -rp "Your Apple ID (the email address): " id
  # notarytool asks for the password itself: it is in no argument and no file
  xcrun notarytool store-credentials "$PROFILE" --apple-id "$id" --team-id "$TEAM"
  exit
fi

KIND="Developer ID Application" REHEARSE=
if [ "${1:-}" = --rehearse ]; then
  REHEARSE=1 KIND="Apple Development"
  shift
fi
[ $# = 2 ] || { sed -n '2,13s/^# \{0,1\}//p' "$0"; exit 2; }
SRC=$1 OUT=$2
[ -d "$SRC/Contents/MacOS" ] || die "$SRC is not an app"

# one certificate of that kind, in our team: a name alone can be another team's
ids=$(security find-identity -v -p codesigning | awk -v k="\"$KIND: " 'index($0, k) {print $2}')
IDENTITY=
for i in $ids; do
  cert=$(security find-certificate -a -Z -p | awk -v h="$i" '
    /^SHA-1 hash:/ {on = ($3 == h)} on && !/^SHA/')
  grep -q "OU *= *$TEAM" <<<"$(openssl x509 -noout -subject <<<"$cert")" || continue
  [ -z "$IDENTITY" ] || die "two \"$KIND\" certificates of $TEAM: remove the old one"
  IDENTITY=$i
done
[ -n "$IDENTITY" ] || die "no \"$KIND\" certificate of $TEAM with its key in this keychain"
if [ -z "$REHEARSE" ]; then
  xcrun notarytool history --keychain-profile "$PROFILE" >/dev/null 2>&1 ||
    die "the notary refuses the stored password, or there is none: run mac-release.sh login"
fi

mkdir -p "$OUT"
W=$(mktemp -d "$OUT/.work.XXXXXX")
trap 'rm -rf "$W"' EXIT
APP=$W/image/VoiceMode.app
mkdir "$W/image"
ditto "$SRC" "$APP"
xattr -cr "$APP"

say "sign, the inside first"
sign() { codesign --force --timestamp --options runtime --sign "$IDENTITY" "$@" 2>&1 | grep -v ': replacing existing signature' || true; }
machos() { find "$APP" -type f -print0 | while IFS= read -r -d '' f; do
  case $(file -b "$f") in Mach-O*) printf '%s\0' "$f" ;; esac
done; }
machos | while IFS= read -r -d '' f; do sign "$f"; done
for f in "$APP"/Contents/Frameworks/*.framework; do sign "$f"; done
# only the app and its helpers run JavaScript, or open the microphone
for f in "$APP"/Contents/Frameworks/*.app "$APP"; do sign --entitlements "$ENTITLEMENTS" "$f"; done

say "check every program in it"
codesign --verify --deep --strict "$APP" || die "the signature does not hold"
n=0
while IFS= read -r -d '' f; do
  d=$(codesign -dvv --entitlements - "$f" 2>&1) || die "not signed: $f"
  grep -q "^TeamIdentifier=$TEAM$" <<<"$d" || die "not our team: $f"
  grep -q '^CodeDirectory.*flags=.*runtime' <<<"$d" || die "no hardened runtime: $f"
  grep -q '^Timestamp=' <<<"$d" || die "no timestamp: $f"
  if grep -q 'get-task-allow' <<<"$d"; then die "can be debugged: $f"; fi
  n=$((n + 1))
done < <(machos)
[ "$n" -gt 9 ] || die "only $n programs found: is this the whole app?"
echo "$n programs, all ours"
# An Electron app has doors that no entitlement shuts: run as plain Node, take
# NODE_OPTIONS, open a debugger, load code from outside its asar. The build
# shuts them (afterPackHook.mjs), in nine bytes after this mark in the framework;
# an app for two chips has the mark twice, and both must be shut
FUSES=000011011
MARK=dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX
f="$APP/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework"
set_=$(LC_ALL=C grep -a -o "$MARK..........." "$f" | LC_ALL=C cut -c35- | sort -u) || true
[ "$set_" = "$FUSES" ] || die "the fuses are \"$set_\", not $FUSES: anyone's script could run in this app"
# a build for our tests may be driven from outside, and is never given out
"$APP/Contents/MacOS/VoiceMode" --remote-debugging-port=0 --version > /dev/null 2>&1 && door=0 || door=$?
[ "$door" = 3 ] || die "it starts with the debugging port open: was it built with FM_TEST_BUILD?"

notarize() { # FILE
  local r id status
  r=$(xcrun notarytool submit "$1" --keychain-profile "$PROFILE" --wait --output-format json) || true
  id=$(plutil -extract id raw - <<<"$r") status=$(plutil -extract status raw - <<<"$r")
  echo "notary: $status ($id)"
  [ "$status" = Accepted ] && return
  xcrun notarytool log "$id" --keychain-profile "$PROFILE" >&2 || true
  die "Apple did not accept $(basename "$1")"
}

if [ -z "$REHEARSE" ]; then
  # the app has a ticket of its own, so it opens offline once it is off the image
  say "Apple's notary: the app"
  ditto -c -k --keepParent "$APP" "$W/app.zip"
  notarize "$W/app.zip"
  xcrun stapler staple -q "$APP"
fi

plist() { /usr/libexec/PlistBuddy -c "Print :$1" "$APP/Contents/Info.plist"; }
NAME=VoiceMode-$(plist CFBundleShortVersionString)-$(lipo -archs "$APP/Contents/MacOS/VoiceMode" | tr ' ' '-')
[ -z "$REHEARSE" ] || NAME=$NAME-rehearsal
DMG=$OUT/$NAME.dmg
say "the disk image: $DMG"
ln -s /Applications "$W/image/Applications"
# where the two icons stand, VoiceMode on the left (make-dmg-layout.py)
cp "$HERE/dmg.DS_Store" "$W/image/.DS_Store"
rm -f "$DMG" "$DMG.sha256"
hdiutil create -quiet -volname VoiceMode -srcfolder "$W/image" -fs HFS+ -format UDZO "$W/$NAME.dmg"
codesign --timestamp --sign "$IDENTITY" "$W/$NAME.dmg"
if [ -z "$REHEARSE" ]; then
  say "Apple's notary: the disk image"
  notarize "$W/$NAME.dmg"
  xcrun stapler staple -q "$W/$NAME.dmg"
  # what Gatekeeper says on a stranger's Mac
  spctl -a -t open --context context:primary-signature -v "$W/$NAME.dmg"
  spctl -a -t exec -v "$APP"
fi
# only a whole one gets the name people download
mv "$W/$NAME.dmg" "$DMG"
(cd "$OUT" && shasum -a 256 "$NAME.dmg" | tee "$NAME.dmg.sha256")
