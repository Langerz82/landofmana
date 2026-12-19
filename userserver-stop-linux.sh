#!/bin/bash

# Stop everything cleanly with one script. "quit" on the userserver saves
# every gameserver connected to it, tells them to close, waits for them to
# exit, then exits itself (each tmux session closes when its node exits).
# A local gameserver that never got logged in to the userserver isn't told to
# close, so it's stopped on its own afterwards.
# To stop only a gameserver (e.g. to restart one world), use
# gameserver-stop-linux.sh.

# stop_session <name> <command> <seconds>: send the command to the session's
# console, wait for node to exit, and kill the session only as a last resort.
stop_session() {
  local name=$1 cmd=$2 limit=$3
  echo "Stopping $name (saving)..."
  tmux send-keys -t "$name" "$cmd" Enter
  for i in $(seq 1 "$limit"); do
    tmux has-session -t "$name" 2>/dev/null || { echo "$name stopped."; return; }
    sleep 1
  done
  echo "$name did not stop after ${limit}s -- killing it."
  tmux kill-session -t "$name"
}

if tmux has-session -t lom-user 2>/dev/null; then
  # The userserver forces its own exit after ~75s whatever happens.
  stop_session lom-user quit 90
else
  echo "lom-user is not running."
fi

# A gameserver closes by itself when the userserver tells it to, or when it
# loses the userserver; give it a moment to finish exiting before checking.
for i in $(seq 1 5); do
  tmux has-session -t lom-game 2>/dev/null || break
  sleep 1
done
if tmux has-session -t lom-game 2>/dev/null; then
  stop_session lom-game quit 75
fi
