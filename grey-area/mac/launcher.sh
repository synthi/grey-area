#!/bin/bash
# Grey Area from the Finder, for the Desktop icons: start, restart, stop, maiden.
#
#   launcher.sh start      start it (if it isn't running), then open the face
#   launcher.sh restart    save norns' state, restart, then open the face
#   launcher.sh stop       save norns' state, then stop
#   launcher.sh maiden     open maiden in the browser
#   launcher.sh face       open the face in the browser
#
# The three Desktop applets made by desktop-icons.sh call this. A launch from the Finder has a
# different PATH than a Terminal: Homebrew first, which is the jackd run-norns-mac.sh must get
# (this Mac also has an older JACK in /usr/local/bin). Progress goes to stdout; a failure prints
# one line to stderr, which the applet shows in a dialog, and exits 1.
#
#   GA_LAUNCH_WAIT   seconds to wait for the face after a start (default 120)
set -u
N=$(cd "$(dirname "$0")/../.." && pwd)
RUN=$N/grey-area/run
FACE=http://127.0.0.1:5557
MAIDEN=http://127.0.0.1:5559
LOGDIR=$HOME/Library/GreyArea/logs
LOG=$LOGDIR/launcher.log
PATH=/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
export PATH
mkdir -p "$LOGDIR" 2>/dev/null

# is Grey Area running? (run status exits 3 when it isn't)
running() { bash "$RUN" status > /dev/null 2>&1; }

# the last word on why it isn't up, for the dialog
why() {
  if [ -f "$HOME/Library/GreyArea/we/logs/matron.log" ] &&
     grep -qi 'cannot find free port\|address already in use' "$HOME/Library/GreyArea/we/logs/"*.log 2>/dev/null; then
    echo "another copy (or another app) is using Grey Area's ports; see $LOGDIR"
  else
    echo "see the logs in $HOME/Library/GreyArea/we/logs (each start keeps the last one in logs/previous)"
  fi
}

# wait for the face page to answer, so the browser doesn't open on a dead page
wait_face() {
  local limit=${1:-120} n=0
  while [ "$n" -lt "$limit" ]; do
    if curl -fsS -o /dev/null --max-time 2 "$FACE/" 2>/dev/null; then return 0; fi
    sleep 1
    n=$((n + 1))
  done
  return 1
}

start() {
  if running; then
    echo "Grey Area is already running"
  else
    echo "Starting Grey Area (JACK, crone, SuperCollider, matron, face, maiden)..."
    if ! bash "$RUN" start >> "$LOG" 2>&1; then
      echo "Grey Area didn't start: $(why)" >&2
      return 1
    fi
  fi
  wait_face "${GA_LAUNCH_WAIT:-120}" || { echo "The face page didn't answer at $FACE: $(why)" >&2; return 1; }
  open "$FACE"
}

case "${1:-}" in
  start) start ;;
  restart)
    echo "Restarting Grey Area (saving norns' state first)..."
    bash "$RUN" restart >> "$LOG" 2>&1 || { echo "Grey Area didn't come back: $(why)" >&2; exit 1; }
    wait_face "${GA_LAUNCH_WAIT:-120}" || { echo "The face page didn't answer at $FACE: $(why)" >&2; exit 1; }
    open "$FACE" ;;
  stop)
    if running; then
      echo "Stopping Grey Area (saving norns' state)..."
      bash "$RUN" stop >> "$LOG" 2>&1 || { echo "Grey Area didn't stop cleanly: $(why)" >&2; exit 1; }
    else
      echo "Grey Area wasn't running"
    fi ;;
  maiden)
    running || { echo "Grey Area isn't running, so there is no maiden" >&2; exit 1; }
    open "$MAIDEN" ;;
  face)
    running || { echo "Grey Area isn't running" >&2; exit 1; }
    open "$FACE" ;;
  -h|--help|help) sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//' ;;
  *) echo "launcher.sh: start, restart, stop, maiden or face" >&2; exit 2 ;;
esac
