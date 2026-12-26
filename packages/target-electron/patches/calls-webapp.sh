#!/usr/bin/env bash
# The page of a call is Delta Chat's @deltachat/calls-webapp, with one change
# of ours: the camera is open only while it is on. Theirs opens it at the start
# of every call and, in an audio call, sends black
# (https://github.com/deltachat/calls-webapp/issues/92).
#
# The change is calls-webapp-src.patch, to their source. Their package holds
# the built page alone, so this builds theirs, which must be the package's own
# byte for byte, then ours, and writes the difference where pnpm finds it.
# After it: pnpm install, for the patch's sum in pnpm-lock.yaml.
set -euo pipefail
VERSION=1.0.1
COMMIT=fa2971e
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"

npm pack --silent "@deltachat/calls-webapp@$VERSION" > /dev/null
tar xzf deltachat-calls-webapp-*.tgz
git clone -q https://github.com/deltachat/calls-webapp src
mkdir -p a/dist b/dist
cd src
git checkout -q "$COMMIT"
pnpm install --frozen-lockfile > /dev/null
pnpm run build > /dev/null
cp dist/index.html ../a/dist/
cmp ../a/dist/index.html ../package/dist/index.html
git apply "$here/calls-webapp-src.patch"
pnpm exec prettier --check src
pnpm run build > /dev/null
cp dist/index.html ../b/dist/
cd ..
git diff --no-index --no-prefix --src-prefix= --dst-prefix= a b \
  > "$here/@deltachat__calls-webapp@$VERSION.patch" || true
grep -c '^[-+]' "$here/@deltachat__calls-webapp@$VERSION.patch"
