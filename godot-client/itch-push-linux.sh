#!/bin/bash
# Pushes the Web build in build/web to itch.io with butler (itch.io's upload
# tool), so the game on the itch.io page is the version just exported. Only
# what changed since the last push is uploaded.
#
#   ./itch-push-linux.sh            push what is in build/web now
#   ./itch-push-linux.sh --auto     as run after a Web export (addons/web_package,
#                                   web-package-linux.sh): does nothing when butler
#                                   isn't installed or logged in, or LOM_ITCH is 0
#
# Once per computer: get butler from https://itchio.itch.io/butler, put it on the
# PATH (or set LOM_BUTLER to it) and run "butler login".
# Once per itch.io page: after the first push, tick "This file will be played in
# the browser" for the new upload on the page's Edit game screen.
#
#   LOM_ITCH=0         don't push after an export (run this by hand instead)
#   LOM_ITCH_TARGET    another page: user/game:channel
#   LOM_BUTLER         path to butler
#
# Push release exports only: a debug export uses the test server settings.
cd "$(dirname "$0")" || exit 1
OUT=build/web
TARGET="${LOM_ITCH_TARGET:-landofmana/landofmana:html5}"
AUTO=
QUIET=()
if [ "$1" = "--auto" ]; then
    AUTO=1
    QUIET=(--noprogress)
    if [ "$LOM_ITCH" = "0" ]; then
        echo "itch.io: LOM_ITCH is 0 -- not pushed. Run itch-push-linux.sh when you are ready."
        exit 0
    fi
fi

BUTLER="${LOM_BUTLER:-$(command -v butler)}"
if [ -z "$BUTLER" ]; then
    echo "itch.io: butler is not installed -- not pushed. See the top of itch-push-linux.sh."
    [ -n "$AUTO" ] && exit 0
    exit 1
fi
# Not logged in: butler would wait for a login, and the editor with it.
if [ -n "$AUTO" ] && [ -z "$BUTLER_API_KEY" ] && [ ! -f "$HOME/.config/itch/butler_creds" ] \
    && [ ! -f "$HOME/Library/Application Support/itch/butler_creds" ]; then
    echo "itch.io: butler is not logged in -- not pushed. Run \"$BUTLER login\" once."
    exit 0
fi

for f in index.html index.js index.wasm index.pck music; do
    if [ ! -e "$OUT/$f" ]; then
        echo "itch.io: no $OUT/$f -- not pushed. Export the Web preset first." >&2
        exit 1
    fi
done
VER="$(sed -n 's/^config\/version="\([^"]*\)".*/\1/p' project.godot)"
if [ -z "$VER" ]; then
    echo "itch.io: no config/version in project.godot -- not pushed." >&2
    exit 1
fi
echo "itch.io: pushing version $VER to $TARGET ..."
# .htaccess and index.pck.gz are for our own web server; itch.io uses index.pck.
if ! "$BUTLER" "${QUIET[@]}" push --if-changed --ignore .htaccess --ignore index.pck.gz --userversion "$VER" "$OUT" "$TARGET"; then
    echo "itch.io: the push FAILED -- the itch.io page still has the previous version." >&2
    exit 1
fi
echo "itch.io: done. The new version is live once itch.io has processed it."
