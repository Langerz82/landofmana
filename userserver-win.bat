cd userserver
call npm install
rem Exit code 70: it stopped after an unexpected error, to be started afresh.
set LOM_RESTART=1
:run
node js/main
if %errorlevel% equ 70 (
  echo The server stopped after an error -- starting it again...
  timeout /t 3 /nobreak
  goto run
)
pause
