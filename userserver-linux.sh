#!/bin/bash

# Stop the running server gracefully instead of `tmux kill-session`, which
# killed it on the spot. Ctrl+C makes it save; the userserver also tells every
# gameserver to save and close. Wait for the session to end on its own (node
# exiting closes it) and only force it after 90s.
if tmux has-session -t lom-user 2>/dev/null; then
  echo "Stopping lom-user (saving)..."
  tmux send-keys -t lom-user C-c
  for i in $(seq 1 90); do
    tmux has-session -t lom-user 2>/dev/null || break
    sleep 1
  done
  if tmux has-session -t lom-user 2>/dev/null; then
    echo "lom-user did not stop after 90s -- killing it."
    tmux kill-session -t lom-user
  fi
fi
cd userserver
npm install

# Node core's own internal debug sections (comma-separated, exact names,
# optional trailing '*' wildcard, case-insensitive) -- e.g. "redis" or
# "fs,redis". Leave empty to disable. Do NOT put "timer", "stream", or a
# bare "*" in here -- those are the sections that print the noisy
# "TIMER ..."/"STREAM ..." lines from lib/internal/timers.js and
# lib/internal/streams/*.
NODE_DEBUG_SECTIONS=""

# NOTE: no longer `> console.log` here -- main.js writes console.log
# itself now (see its console.log/info/warn/error patch), so this process's
# real stdout/stderr stay attached to the tmux pane and `tmux attach -t
# lom-user` shows live output again. Redirecting here too used to open a
# SECOND, independent writer to the exact same console.log file underneath
# the one main.js already owns -- two file descriptors racing to write the
# same path is what was producing garbled/incomplete-looking output there.
#
# Node core itself prints internal diagnostics straight to stderr whenever
# NODE_DEBUG names a matching section (see NODE_DEBUG_SECTIONS above).
# tmux's server inherits/caches whatever environment was around when it was
# first started, so a NODE_DEBUG set in some earlier shell can otherwise
# leak into every session tmux creates from then on -- setting it explicitly
# right here makes this launch immune to that regardless of what the
# surrounding shell/tmux server happens to have.
tmux new -d -s lom-user "NODE_DEBUG=$NODE_DEBUG_SECTIONS bash ../run-server-linux.sh"
