#!/bin/bash
# Builds the CrazyGames upload in build/crazygames (+ build/crazygames.zip):
# exports the "CrazyGames" preset (when GODOT is set) and adds music/ next to
# index.html -- the music is left out of that preset's .pck to keep the first
# download small, and the game fetches each track when its map plays
# (scripts/world/audio_manager.gd).
#
#   GODOT=/path/to/Godot_v4.7-stable_linux.x86_64 ./crazygames-package-linux.sh
#   ./crazygames-package-linux.sh        (after exporting the preset in the editor)
set -e
cd "$(dirname "$0")"
OUT=build/crazygames
mkdir -p "$OUT"
if [ -n "$GODOT" ]; then
    "$GODOT" --headless --path . --export-release CrazyGames "$OUT/index.html"
fi
if [ ! -f "$OUT/index.html" ]; then
    echo "No $OUT/index.html: export the CrazyGames preset first (or set GODOT)." >&2
    exit 1
fi
mkdir -p "$OUT/music"
cp assets/audio/music/map*.ogg "$OUT/music/"
rm -f build/crazygames.zip
(cd "$OUT" && zip -qr ../crazygames.zip .)
echo "Upload build/crazygames.zip (or every file in $OUT) to CrazyGames as an HTML5 game."
for f in index.pck index.wasm; do
    [ -f "$OUT/$f" ] && echo "  $f: $(( $(stat -c%s "$OUT/$f") / 1048576 )) MB, gzipped $(( $(gzip -6 -c "$OUT/$f" | wc -c) / 1048576 )) MB"
done
