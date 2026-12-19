#!/bin/bash

# Stop the userserver cleanly: send "quit" to its console, then wait until
# node has exited (the tmux session closes by itself when it does). Run
# gameserver-stop-linux.sh first; if a gameserver is still connected, the
# userserver tells it to save and close before exiting.
if ! tmux has-session -t lom-user 2>/dev/null; then
  echo "lom-user is not running."
  exit 0
fi

echo "Stopping lom-user (saving)..."
tmux send-keys -t lom-user "quit" Enter
while tmux has-session -t lom-user 2>/dev/null; do sleep 1; done
echo "lom-user stopped."
