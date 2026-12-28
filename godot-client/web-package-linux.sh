#!/bin/bash
# Finishes the Web build in build/web: exports the "Web" preset (when GODOT is
# set), adds music/ next to index.html -- the music is left out of that
# preset's .pck to keep the first download small, and the game fetches each
# track when its map plays (scripts/world/audio_manager.gd) -- writes
# index.pck.gz next to index.pck (which is kept, for testing locally or a
# server without the .htaccess) and copies web/htaccess to .htaccess, so
# Apache serves index.pck.gz for requests to index.pck.
# tools/makezips leaves index.pck out of web.zip.
#
#   GODOT=/path/to/Godot_v4.7-stable_linux.x86_64 ./web-package-linux.sh
#   ./web-package-linux.sh        (after exporting the preset in the editor)
# When this does the export, it also pushes it to itch.io (itch-push-linux.sh).
set -e
cd "$(dirname "$0")"
OUT=build/web
EXPORTED=
mkdir -p "$OUT"
# Keep Godot from importing build/ (the music copied there would be packed again).
: > build/.gdignore
# --no-export: package what is already exported (the editor's Web Package
# plugin runs this after exporting the preset). LOM_PACKAGING stops that
# plugin packaging again during the headless export below.
if [ -n "$GODOT" ] && [ "$1" != "--no-export" ]; then
    LOM_PACKAGING=1 "$GODOT" --headless --path . --export-release Web "$OUT/index.html"
    EXPORTED=1
fi
if [ ! -f "$OUT/index.html" ]; then
    echo "No $OUT/index.html: export the Web preset first (or set GODOT)." >&2
    exit 1
fi
mkdir -p "$OUT/music"
cp assets/audio/music/map*.ogg "$OUT/music/"
gzip -9 -k -f "$OUT/index.pck"   # writes index.pck.gz, keeps index.pck
cp web/htaccess "$OUT/.htaccess"
echo "Upload every file in $OUT except index.pck -- including .htaccess, index.pck.gz and music/ -- to the game's folder on the web server"
echo "  (or upload web.zip from tools/makezips, which already leaves index.pck out)."
for f in index.pck index.pck.gz; do
    [ -f "$OUT/$f" ] && echo "  $f: $(( $(stat -c%s "$OUT/$f") / 1048576 )) MB"
done
if [ -n "$EXPORTED" ]; then bash ./itch-push-linux.sh --auto; fi
