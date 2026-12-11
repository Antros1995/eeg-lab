#!/usr/bin/env bash
# Builds the iPhone app "EEG Lab" and (if asked) installs it on the connected iPhone.
#
# Usage, from PowerShell (iPhone connected with the cable and unlocked):
#   wsl -d Ubuntu-24.04 -- bash /mnt/c/<path>/eeg-iphone/tools/install_iphone.sh [install|build]
#
# The sources are in eeg-iphone (ios/ = Swift shell, web/ = the page). The build runs in a copy
# inside Ubuntu (~/eeg-iphone-build): building directly on /mnt/c is very slow.
set -euo pipefail
. "$HOME/.profile"

SOURCE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$HOME/eeg-iphone-build"

mkdir -p "$WORK"
# Swift shell (without touching the build folder .build and the xtool/ output)
rsync -a --delete --exclude .build --exclude xtool --exclude Sources/EEGLab/web "$SOURCE/ios/" "$WORK/"
# web page, inside the app resources
mkdir -p "$WORK/Sources/EEGLab/web"
rsync -a --delete "$SOURCE/web/" "$WORK/Sources/EEGLab/web/"
cd "$WORK"

case "${1:-install}" in
  build)
    xtool dev build
    ;;
  install)
    # xtool reads the keyboard with epoll: with /dev/null it gets stuck (EPERM), so it gets an empty pipe
    exec 3< <(sleep 3600)
    pipe_pid=$!
    status=0
    xtool dev run --usb <&3 || status=$?
    kill "$pipe_pid" 2>/dev/null || true
    exit "$status"
    ;;
  *)
    echo "Usage: install_iphone.sh [install|build]"
    exit 1
    ;;
esac
