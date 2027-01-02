@echo off
rem Finishes the Web build in build\web: exports the "Web" preset (when GODOT is
rem set), adds music\ next to index.html -- the music is left out of that
rem preset's .pck to keep the first download small, and the game fetches each
rem track when its map plays (scripts\world\audio_manager.gd) -- writes
rem index.pck.gz next to index.pck (which is kept, for testing locally or a
rem server without the .htaccess) and copies web\htaccess to .htaccess, so
rem Apache serves index.pck.gz for requests to index.pck.
rem tools\makezips leaves index.pck out of web.zip.
rem
rem   set GODOT=C:\path\to\Godot_v4.7-stable_win64.exe
rem   web-package-win.bat
rem or export the Web preset in the editor first and just run this.
rem When this does the export, it also pushes it to itch.io (itch-push-win.bat).
setlocal
cd /d "%~dp0"
set OUT=build\web
set EXPORTED=
if not exist %OUT% mkdir %OUT%
rem Keep Godot from importing build\ (the music copied there would be packed again).
type nul > build\.gdignore
rem --no-export: package what is already exported (the editor's Web Package
rem plugin runs this after exporting the preset). LOM_PACKAGING stops that
rem plugin packaging again during the headless export below.
if "%~1"=="--no-export" goto package
if defined GODOT (
    set LOM_PACKAGING=1
    "%GODOT%" --headless --path . --export-release Web %OUT%\index.html
    if errorlevel 1 (
        echo The export failed -- not packaging the last one.
        exit /b 1
    )
    set EXPORTED=1
)
:package
if not exist %OUT%\index.html (
    echo No %OUT%\index.html: export the Web preset first, or set GODOT.
    exit /b 1
)
if not exist %OUT%\music mkdir %OUT%\music
copy /Y assets\audio\music\map*.ogg %OUT%\music\ >nul
powershell -NoProfile -Command "$i=[IO.File]::OpenRead('%OUT%\index.pck'); $o=[IO.File]::Create('%OUT%\index.pck.gz'); $g=New-Object IO.Compression.GZipStream($o,[IO.Compression.CompressionLevel]::Optimal); $i.CopyTo($g); $g.Dispose(); $o.Dispose(); $i.Dispose()"
if errorlevel 1 (
    echo Could not write %OUT%\index.pck.gz -- index.pck kept.
    exit /b 1
)
copy /Y web\htaccess %OUT%\.htaccess >nul
echo Upload every file in %OUT% except index.pck -- including .htaccess, index.pck.gz and music\ -- to the game folder on the web server
echo   (or upload web.zip from tools\makezips, which already leaves index.pck out).
if defined EXPORTED call itch-push-win.bat --auto
endlocal
