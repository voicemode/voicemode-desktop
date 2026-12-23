#!/bin/bash

# fm: VoiceMode's help is our own page, static/help/en/help.html
# (bin/help/check-help.js checks it). This script would put Delta Chat's help
# back in its place, so it stops here.
echo "create-local-help.sh: VoiceMode's help is its own; see bin/help/check-help.js" >&2
exit 1

# update offline help; requires deltachat-pages repository to
# be at relative path ../deltachat-pages
set -e

rm static/help/*.png
../deltachat-pages/tools/create-local-help.py ../deltachat-pages/result static/help --add_pagefind

# remove the existing pagefind directory, before creating a new one
rm -rf ./static/help/pagefind
npx pagefind --site ./static/help/

node ./bin/help/help-translations.js

echo
echo "☝️ compliance warning: pr title must read:"
echo "change: update local help"
echo
