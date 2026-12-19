@echo off
rem Brings shared\shared.zip and shared\manifest.json up to date with the
rem .json files under shared\data and shared\maps. The gameserver does this
rem itself when it starts; run this to update them without starting it, e.g.
rem before committing or building a client. Can be run from any folder.

where node >nul 2>nul
if errorlevel 1 (
    echo Node.js was not found. Install it from https://nodejs.org/ and try again.
    pause
    exit /b 1
)

node "%~dp0make.mjs"
if errorlevel 1 (
    echo.
    echo make.mjs failed - see the messages above.
    pause
    exit /b 1
)

pause
