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
# Keep Godot from importing build/ (the music copied there would be packed again).
: > build/.gdignore
# --no-export: package what is already exported (the editor's Web Package
# plugin runs this after exporting the preset). LOM_PACKAGING stops that
# plugin packaging again during the headless export below.
if [ -n "$GODOT" ] && [ "$1" != "--no-export" ]; then
    LOM_PACKAGING=1 "$GODOT" --headless --path . --export-release CrazyGames "$OUT/index.html"
fi
if [ ! -f "$OUT/index.html" ]; then
    echo "No $OUT/index.html: export the CrazyGames preset first (or set GODOT)." >&2
    exit 1
fi
mkdir -p "$OUT/music"
cp assets/audio/music/map*.ogg "$OUT/music/"
# index.pck pre-gzipped (served by .htaccess to browsers that accept gzip),
# so the first download stays under CrazyGames' 50 MB limit.
gzip -9 -k -f "$OUT/index.pck"
cp crazygames/htaccess "$OUT/.htaccess"
# Upload for CrazyGames hosting (HTML5): without the web-server-only files.
rm -f build/crazygames.zip build/crazygames-upload.zip
(cd "$OUT" && zip -qr ../crazygames-upload.zip . -x .htaccess -x index.pck.gz -x '*.import')
# The same files as a folder, for the developer portal's "Select folder".
rm -rf build/crazygames-upload
mkdir -p build/crazygames-upload
(cd build/crazygames-upload && unzip -q ../crazygames-upload.zip)
# index.pck stays in $OUT too (for testing locally); a self-hosted server only
# needs index.pck.gz (.htaccess serves it for index.pck), and tools/makezips
# leaves index.pck out of crazygames.zip.
echo "Upload every file in $OUT except index.pck -- including .htaccess and index.pck.gz -- to the game's folder on the web server"
echo "To let CrazyGames host it (recommended), upload build/crazygames-upload (Select folder) or build/crazygames-upload.zip as a Godot game."
for f in crazygames-upload/index.pck crazygames/index.pck.gz crazygames/index.wasm; do
    [ -f "build/$f" ] && echo "  $f: $(( $(stat -c%s "build/$f") / 1048576 )) MB, gzipped $(( $(gzip -6 -c "build/$f" | wc -c) / 1048576 )) MB"
done
