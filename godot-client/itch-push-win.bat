@echo off
rem Pushes the Web build in build\web to itch.io with butler (itch.io's upload
rem tool), so the game on the itch.io page is the version just exported. Only
rem what changed since the last push is uploaded.
rem
rem   itch-push-win.bat            push what is in build\web now
rem   itch-push-win.bat --auto     as run after a Web export (addons\web_package,
rem                                web-package-win.bat): does nothing when butler
rem                                isn't installed or logged in, or LOM_ITCH is 0
rem
rem Once per computer: get butler from https://itchio.itch.io/butler, unzip it to
rem C:\butler (or anywhere on the PATH, or set LOM_BUTLER to butler.exe) and run
rem "butler login".
rem Once per itch.io page: after the first push, tick "This file will be played
rem in the browser" for the new upload on the page's Edit game screen.
rem
rem   LOM_ITCH=0         don't push after an export (run this by hand instead)
rem   LOM_ITCH_TARGET    another page: user/game:channel
rem   LOM_BUTLER         path to butler.exe
rem
rem Push release exports only: a debug export uses the test server settings.
setlocal
cd /d "%~dp0"
set OUT=build\web
if not defined LOM_ITCH_TARGET set LOM_ITCH_TARGET=landofmana/landofmana:html5
set AUTO=
set QUIET=
if "%~1"=="--auto" set AUTO=1
if defined AUTO set QUIET=--noprogress
if defined AUTO if "%LOM_ITCH%"=="0" (
    echo itch.io: LOM_ITCH is 0 -- not pushed. Run itch-push-win.bat when you are ready.
    exit /b 0
)

set "BUTLER=%LOM_BUTLER%"
if not defined BUTLER for %%B in (butler.exe) do set "BUTLER=%%~$PATH:B"
if not defined BUTLER if exist C:\butler\butler.exe set "BUTLER=C:\butler\butler.exe"
if defined BUTLER goto found
echo itch.io: butler is not installed -- not pushed. See the top of itch-push-win.bat.
if defined AUTO exit /b 0
exit /b 1

:found
rem Not logged in: butler would wait for a login, and the editor with it.
if not defined AUTO goto push
if defined BUTLER_API_KEY goto push
if exist "%USERPROFILE%\.config\itch\butler_creds" goto push
if defined HOME if exist "%HOME%\.config\itch\butler_creds" goto push
echo itch.io: butler is not logged in -- not pushed. Run "%BUTLER%" login once.
exit /b 0

:push
set MISSING=
for %%F in (index.html index.js index.wasm index.pck music) do if not exist "%OUT%\%%F" set "MISSING=%%F"
if defined MISSING (
    echo itch.io: no %OUT%\%MISSING% -- not pushed. Export the Web preset first.
    exit /b 1
)
set VER=
for /f "tokens=2 delims==" %%V in ('findstr /b /c:"config/version=" project.godot') do set "VER=%%~V"
if not defined VER (
    echo itch.io: no config/version in project.godot -- not pushed.
    exit /b 1
)
echo itch.io: pushing version %VER% to %LOM_ITCH_TARGET% ...
rem .htaccess and index.pck.gz are for our own web server; itch.io uses index.pck.
"%BUTLER%" %QUIET% push --if-changed --ignore .htaccess --ignore index.pck.gz --userversion "%VER%" "%OUT%" "%LOM_ITCH_TARGET%"
if errorlevel 1 (
    echo itch.io: the push FAILED -- the itch.io page still has the previous version.
    exit /b 1
)
echo itch.io: done. The new version is live once itch.io has processed it.
exit /b 0
