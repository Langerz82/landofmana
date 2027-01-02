@echo off
rem Builds the CrazyGames upload in build\crazygames (+ build\crazygames.zip):
rem exports the "CrazyGames" preset (when GODOT is set) and adds music\ next to
rem index.html -- the music is left out of that preset's .pck to keep the first
rem download small, and the game fetches each track when its map plays
rem (scripts\world\audio_manager.gd).
rem
rem   set GODOT=C:\path\to\Godot_v4.7-stable_win64.exe
rem   crazygames-package-win.bat
rem or export the CrazyGames preset in the editor first and just run this.
setlocal
cd /d "%~dp0"
set OUT=build\crazygames
if not exist %OUT% mkdir %OUT%
rem Keep Godot from importing build\ (the music copied there would be packed again).
type nul > build\.gdignore
rem --no-export: package what is already exported (the editor's Web Package
rem plugin runs this after exporting the preset). LOM_PACKAGING stops that
rem plugin packaging again during the headless export below.
if "%~1"=="--no-export" goto package
if defined GODOT (
    set LOM_PACKAGING=1
    "%GODOT%" --headless --path . --export-release CrazyGames %OUT%\index.html
    if errorlevel 1 (
        echo The export failed -- not packaging the last one.
        exit /b 1
    )
)
:package
if not exist %OUT%\index.html (
    echo No %OUT%\index.html: export the CrazyGames preset first, or set GODOT.
    exit /b 1
)
if not exist %OUT%\music mkdir %OUT%\music
copy /Y assets\audio\music\map*.ogg %OUT%\music\ >nul
rem index.pck pre-gzipped (served by .htaccess to browsers that accept gzip),
rem so the first download stays under CrazyGames' 50 MB limit.
powershell -NoProfile -Command "$i=[IO.File]::OpenRead('%OUT%\index.pck'); $o=[IO.File]::Create('%OUT%\index.pck.gz'); $g=New-Object IO.Compression.GZipStream($o,[IO.Compression.CompressionLevel]::Optimal); $i.CopyTo($g); $g.Dispose(); $o.Dispose(); $i.Dispose()"
if errorlevel 1 (
    echo Could not write %OUT%\index.pck.gz -- stopping.
    exit /b 1
)
copy /Y crazygames\htaccess %OUT%\.htaccess >nul
rem Upload for CrazyGames hosting (HTML5), without the web-server-only files.
rem tar (built into Windows 10+) writes music/ with forward slashes; Compress-Archive
rem on Windows PowerShell writes "music\map0.ogg", which breaks on Linux hosts.
if exist build\crazygames.zip del build\crazygames.zip
if exist build\crazygames-upload.zip del build\crazygames-upload.zip
tar -a -c -f build\crazygames-upload.zip -C %OUT% --exclude=.htaccess --exclude=index.pck.gz --exclude=*.import *
rem The same files as a folder, for the developer portal's "Select folder".
if exist build\crazygames-upload rmdir /s /q build\crazygames-upload
mkdir build\crazygames-upload
tar -x -f build\crazygames-upload.zip -C build\crazygames-upload
rem index.pck stays in %OUT% too (for testing locally); a self-hosted server only
rem needs index.pck.gz (.htaccess serves it for index.pck).
echo Upload every file in %OUT% except index.pck -- including .htaccess and index.pck.gz -- to the game folder on the web server,
echo or, to let CrazyGames host it (recommended), upload the build\crazygames-upload folder (Select folder) as a Godot game.
endlocal
