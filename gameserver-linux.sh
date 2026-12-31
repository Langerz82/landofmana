#!/bin/bash

# Stop the running server gracefully instead of `tmux kill-session`, which
# killed it on the spot. Ctrl+C makes it save; the userserver also tells every
# gameserver to save and close. Wait for the session to end on its own (node
# exiting closes it) and only force it after 75s.
if tmux has-session -t lom-game 2>/dev/null; then
  echo "Stopping lom-game (saving)..."
  tmux send-keys -t lom-game C-c
  for i in $(seq 1 75); do
    tmux has-session -t lom-game 2>/dev/null || break
    sleep 1
  done
  if tmux has-session -t lom-game 2>/dev/null; then
    echo "lom-game did not stop after 75s -- killing it."
    tmux kill-session -t lom-game
  fi
fi
cd gameserver
npm install

# Node core's own internal debug sections (comma-separated, exact names,
# optional trailing '*' wildcard, case-insensitive) -- e.g. "redis" or
# "fs,redis". Leave empty to disable. Do NOT put "timer", "stream", or a
# bare "*" in here -- those are the sections that print the noisy
# "TIMER ..."/"STREAM ..." lines from lib/internal/timers.js and
# lib/internal/streams/*.
NODE_DEBUG_SECTIONS=""

# NOTE: no longer `> console.log` here -- see userserver-linux.sh's
# identical NOTE for why (main.js now writes console.log itself; the shell
# redirection was both hiding tmux's live output and racing main.js's own
# writer on the same file).
#
# NODE_DEBUG_SECTIONS is set explicitly rather than left to inherit from
# tmux's cached environment -- see userserver-linux.sh's NOTE.
tmux new -d -s lom-game "NODE_DEBUG=$NODE_DEBUG_SECTIONS bash ../run-server-linux.sh"
