#!/bin/bash
# The Desktop icons that run Grey Area with a double-click, no Terminal:
#
#   Grey Area            start it (if it isn't running), then open the face
#   Grey Area Reiniciar  save norns' state, restart, open the face (use it after plugging
#                        headphones in or out, or to pick up a new audio device)
#   Grey Area Apagar     save norns' state, then stop (SLEEP does the same from the menu)
#
# Each is a small applet (osacompile) that calls grey-area/mac/launcher.sh, which holds the logic;
# a failed start shows a dialog with the log's folder instead of a silent bounce. The icon is the
# project's own logo (grey-area/face/public/favicon.svg), drawn at 1024 and cached in
# ~/Library/GreyArea/icons, so nothing is added to the repository.
#
#   Usage: grey-area/mac/desktop-icons.sh            (again after moving the clone: it rewrites them)
#          GA_ICON_DIR=~/Applications grey-area/mac/desktop-icons.sh   to put them elsewhere
set -u
N=$(cd "$(dirname "$0")/../.." && pwd)
DESK=${GA_ICON_DIR:-$HOME/Desktop}
LAUNCH=$N/grey-area/mac/launcher.sh
ICON_DIR=$HOME/Library/GreyArea/icons
ICNS=$ICON_DIR/grey-area.icns
SVG=$N/grey-area/face/public/favicon.svg
PNG=$N/grey-area/face/public/apple-touch-icon.png

mkdir -p "$ICON_DIR" "$DESK" || exit 1

# the logo at 1024 (QuickLook draws the SVG; the 180 px PNG is the fallback), then an .icns.
# sips can't write .icns here (error 13), so the iconset sizes go through iconutil, which is
# the documented way and works.
if [ ! -f "$ICNS" ] || [ "$ICNS" -ot "$SVG" ]; then
  tmp=$(mktemp -d)
  if [ -f "$SVG" ] && qlmanage -t -s 1024 -o "$tmp" "$SVG" > /dev/null 2>&1 && [ -f "$tmp/favicon.svg.png" ]; then
    src=$tmp/favicon.svg.png
  elif [ -f "$PNG" ]; then
    sips -z 1024 1024 "$PNG" --out "$tmp/icon.png" > /dev/null && src=$tmp/icon.png
  else
    echo "desktop-icons.sh: no logo found at $SVG" >&2
    exit 1
  fi
  iconset_dir="$tmp/icon.iconset"
  mkdir -p "$iconset_dir"
  for s in 16 32 64 128 256 512; do
    sips -z "$s" "$s" "$src" --out "$iconset_dir/icon_${s}x${s}.png" > /dev/null
  done
  sips -z 1024 1024 "$src" --out "$iconset_dir/icon_512x512@2x.png" > /dev/null
  iconutil -c icns "$iconset_dir" -o "$ICNS" || { echo "desktop-icons.sh: iconutil couldn't write $ICNS" >&2; exit 1; }
  rm -rf "$tmp"
fi

# an applet that runs one launcher command; its stderr becomes the dialog's text
make_app() { # NAME COMMAND
  app=$DESK/$1.app
  rm -rf "$app"
  osacompile -o "$app" -e "on run
	try
		with timeout of 600 seconds
			do shell script \"$LAUNCH $2\"
		end timeout
	on error msg number errnum
		display dialog msg buttons {\"OK\"} default button 1 with title \"Grey Area\" with icon caution
	end try
end run" || { echo "desktop-icons.sh: couldn't make $app" >&2; return 1; }
  [ -f "$ICNS" ] && cp "$ICNS" "$app/Contents/Resources/applet.icns"
  # the Finder caches an applet's icon on first sight: a new timestamp makes it look again
  touch "$app"
}

make_app "Grey Area" start &&
make_app "Grey Area Reiniciar" restart &&
make_app "Grey Area Apagar" stop || exit 1

echo "Icons in $DESK:"
echo "  Grey Area            start, then the face opens in the browser"
echo "  Grey Area Reiniciar  restart (saves norns' state first)"
echo "  Grey Area Apagar     stop (saves norns' state first)"
echo
echo "Double-click to use them; drag them to the Dock to keep them at hand."
