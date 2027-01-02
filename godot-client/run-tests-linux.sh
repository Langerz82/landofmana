#!/bin/bash
# Runs the client's tests (tests/), as GitHub does for every push
# (.github/workflows/tests.yml), and says which failed.
#
#   GODOT=/path/to/Godot_v4.7-stable_linux.x86_64 ./run-tests-linux.sh offline
#   ./run-tests-linux.sh online                  (with redis and both servers running here)
#   ./run-tests-linux.sh story_test stun_test    (just these)
#
# offline: the tests that need no server. online: all the others, on a screen of
# their own (xvfb-run) if there is none: without one the window is 64x64, too small
# for those that click on things. A new tests/*_test.tscn is run too, as an online
# one unless it's listed below.
#
# The online tests make about ten accounts, so the user server's
# "max_accounts_per_ip_per_hour" (5) has to be higher.
#
# What each test wrote is kept in $LOGS (/tmp/lom-godot-tests).
cd "$(dirname "$0")"
GODOT=${GODOT:-godot}
LOGS=${LOGS:-/tmp/lom-godot-tests}
LIMIT=280 # seconds for one test (systems_test gives up by itself after 240)

OFFLINE="compile_all shared_rules_test server_messages_test connection_test delay_test alarm_test player_actions_test"
# Not run: these only write down what they see, or need a monster to die in time.
SKIP="observer_test mobsync_test flash_capture_test"

online() {
    for scene in tests/*_test.tscn; do
        name=$(basename "$scene" .tscn)
        case " $OFFLINE $SKIP " in *" $name "*) ;; *) echo "$name" ;; esac
    done
}

# An error in a script doesn't end Godot, so its exit code alone isn't enough.
run() {
    log="$LOGS/$1.log"
    case " $OFFLINE " in
        *" $1 "*) timeout $LIMIT "$GODOT" --headless --path . "res://tests/$1.tscn" > "$log" 2>&1 ;;
        *) timeout $LIMIT "${SCREEN[@]}" "$GODOT" --rendering-driver opengl3 --audio-driver Dummy \
            --path . "res://tests/$1.tscn" > "$log" 2>&1 ;;
    esac
    code=$?
    [ $code -eq 124 ] && echo "TIMEOUT after $LIMIT seconds" >> "$log"
    [ $code -eq 0 ] && ! grep -qE '^FAIL|SCRIPT ERROR|Parse Error' "$log"
}

case "$1" in
    offline) tests=$OFFLINE ;;
    online) tests=$(online) ;;
    '') echo "Which tests? offline, online or their names." >&2; exit 2 ;;
    *) tests=$* ;;
esac

SCREEN=()
[ -z "$DISPLAY" ] && SCREEN=(xvfb-run -a -s "-screen 0 1280x1024x24")
mkdir -p "$LOGS"
failed=
for name in $tests; do
    start=$SECONDS
    result=ok
    if ! run "$name"; then
        # They play a real game, against the clock: a busy computer gets a second try.
        cp "$log" "$LOGS/$name.first.log"
        if run "$name"; then result="ok, the second time"; else result=FAILED; failed="$failed $name"; fi
    fi
    printf '%-26s %4ss  %s\n' "$name" $((SECONDS - start)) "$result"
    if [ "$result" != ok ]; then
        why=$(grep -E -A2 '^FAIL|SCRIPT ERROR|Parse Error|^TIMEOUT' "$LOGS/$name.first.log" | head -30)
        [ -n "$why" ] || why=$(tail -n 15 "$LOGS/$name.first.log")
        cut -c1-300 <<< "$why"
    fi
done

if [ -n "$failed" ]; then
    echo "Failed:$failed (see $LOGS)"
    exit 1
fi
echo "All passed."
