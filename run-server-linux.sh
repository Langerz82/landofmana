#!/bin/bash

# Runs the server of the current folder: used by gameserver-linux.sh and
# userserver-linux.sh, inside their tmux session. Exit code 70 means that it
# stopped after an unexpected error, to be started afresh (shared/server/restart.js).
# Anything else (quit, Ctrl+C, a wrong setting) ends here.
export LOM_RESTART=1
while true; do
  node ./js/main
  [ $? -eq 70 ] || break
  echo "The server stopped after an error (see console.1.log) -- starting it again in 3s..."
  sleep 3
done
