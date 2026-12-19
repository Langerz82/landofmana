#!/bin/bash

# Stop the gameserver cleanly: send "quit" to its console, then wait until
# node has exited (the tmux session closes by itself when it does). Only
# needed to stop a gameserver on its own (e.g. to restart one world) --
# userserver-stop-linux.sh stops the gameservers too. The gameserver saves
# through the userserver, so the userserver must still be running.
if ! tmux has-session -t lom-game 2>/dev/null; then
  echo "lom-game is not running."
  exit 0
fi

echo "Stopping lom-game (saving)..."
tmux send-keys -t lom-game "quit" Enter
while tmux has-session -t lom-game 2>/dev/null; do sleep 1; done
echo "lom-game stopped."
