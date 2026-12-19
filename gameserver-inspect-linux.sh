#!/bin/bash

# Stop a running gameserver cleanly first (it saves), and wait for it to exit
# so the new one can take its port. `tmux kill-session` used to start the
# new server while the old one was still saving and holding the port.
./gameserver-stop-linux.sh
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
# identical NOTE for why.
#
# NODE_DEBUG_SECTIONS is set explicitly rather than left to inherit from
# tmux's cached environment -- see userserver-linux.sh's NOTE.
# SECURITY: the debugger can run any code in the server, so it only listens
# on this machine (it used to listen on 0.0.0.0, open to the network). To
# debug from another computer, tunnel the port over SSH:
#   ssh -L 9229:127.0.0.1:9229 you@this-server
# then attach to localhost:9229 there (chrome://inspect or VS Code).
tmux new -d -s lom-game "NODE_DEBUG=$NODE_DEBUG_SECTIONS node --inspect-brk=127.0.0.1:9229 js/main"
