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
if defined GODOT (
    "%GODOT%" --headless --path . --export-release CrazyGames %OUT%\index.html
)
if not exist %OUT%\index.html (
    echo No %OUT%\index.html: export the CrazyGames preset first, or set GODOT.
    exit /b 1
)
if not exist %OUT%\music mkdir %OUT%\music
copy /Y assets\audio\music\map*.ogg %OUT%\music\ >nul
if exist build\crazygames.zip del build\crazygames.zip
powershell -NoProfile -Command "Compress-Archive -Path '%OUT%\*' -DestinationPath 'build\crazygames.zip'"
echo Upload build\crazygames.zip (or every file in %OUT%) to CrazyGames as an HTML5 game.
endlocal
