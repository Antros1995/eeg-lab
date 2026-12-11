#!/usr/bin/env bash
# Prepares Ubuntu (WSL) to build the iPhone app with xtool.
#
# Usage, from PowerShell:
#   wsl -d Ubuntu-24.04 -- bash /mnt/c/<path>/eeg-iphone/tools/prepare_ubuntu.sh [part]
# part = system | swift | xtool | check | all (nothing = all)
#
#   system   Ubuntu packages (asks for the Ubuntu password)
#   swift    Swift toolchain with swiftly, the official installer of swift.org (in the home, no password)
#   xtool    xtool in ~/.local/bin (no password)
#   check    says what is there and what is missing
#
# It can be run again as many times as needed: it skips what is already there.
# Sources: https://www.swift.org/install/linux/ and the "Installation-Linux" guide of xtool.
set -euo pipefail

export SWIFTLY_HOME_DIR="${SWIFTLY_HOME_DIR:-$HOME/.local/share/swiftly}"
export PATH="$HOME/.local/bin:$PATH"
[ -f "$SWIFTLY_HOME_DIR/env.sh" ] && . "$SWIFTLY_HOME_DIR/env.sh"
if [ -z "${USBMUXD_SOCKET_ADDRESS:-}" ] && grep -q USBMUXD_SOCKET_ADDRESS "$HOME/.profile" 2>/dev/null; then
  eval "$(grep '^export USBMUXD_SOCKET_ADDRESS=' "$HOME/.profile")"
fi

PACKAGES=(
  # xtool: talking to the iPhone (usbmuxd) + ideviceinfo for the checks
  usbmuxd libimobiledevice-utils
  # xtool is an AppImage: it needs FUSE
  libfuse2t64
  # Swift on Ubuntu 24.04 (list of the official Swift Docker image)
  binutils git gnupg libc6-dev libcurl4-openssl-dev libedit2 libgcc-13-dev libncurses-dev
  libpython3-dev libsqlite3-0 libstdc++-13-dev libxml2-dev libz3-dev pkg-config tzdata
  unzip zip zlib1g-dev curl ca-certificates
)

part_system() {
  echo "== Ubuntu packages (type the Ubuntu password when asked: it is not shown while you type) =="
  sudo apt-get update
  sudo apt-get install -y "${PACKAGES[@]}"
  echo "Ubuntu packages: done."
}

part_swift() {
  echo "== Swift =="
  if command -v swift >/dev/null 2>&1 && swift --version 2>&1 | grep -q "Swift version 6\.\([4-9]\|[1-9][0-9]\)"; then
    echo "Swift is already there: $(swift --version 2>&1 | grep 'Swift version')"
    return
  fi
  local tmp
  tmp=$(mktemp -d)
  (
    cd "$tmp"
    curl -fL -O "https://download.swift.org/swiftly/linux/swiftly-$(uname -m).tar.gz"
    tar zxf "swiftly-$(uname -m).tar.gz"
    ./swiftly init --assume-yes --quiet-shell-followup
  )
  rm -rf "$tmp"
  . "$SWIFTLY_HOME_DIR/env.sh"
  hash -r
  echo "Swift: $(swift --version 2>&1 | grep 'Swift version' || echo 'installed, but it does not start yet (Ubuntu packages missing?)')"
}

# Version used: 2.0.0-beta.2. With 1.24.0 the verification code did not always arrive at login, and after
# the beta moved the SDK to ~/.config/xtool the old version no longer finds it.
XTOOL_VERSION="2.0.0-beta.2"

part_xtool() {
  echo "== xtool $XTOOL_VERSION =="
  mkdir -p "$HOME/.local/bin"
  curl -fL "https://github.com/xtool-org/xtool/releases/download/$XTOOL_VERSION/xtool-$(uname -m).AppImage" \
    -o "$HOME/.local/bin/xtool-beta.download"
  chmod +x "$HOME/.local/bin/xtool-beta.download"
  mv -f "$HOME/.local/bin/xtool-beta.download" "$HOME/.local/bin/xtool-beta"
  # "xtool" points to the beta (an old xtool file, if any, is kept as xtool-old)
  if [ -e "$HOME/.local/bin/xtool" ] && [ ! -L "$HOME/.local/bin/xtool" ]; then
    mv -f "$HOME/.local/bin/xtool" "$HOME/.local/bin/xtool-old"
  fi
  ln -sfn xtool-beta "$HOME/.local/bin/xtool"
  echo "xtool $XTOOL_VERSION in ~/.local/bin/xtool-beta (xtool → xtool-beta)"
}

part_check() {
  echo "== Check =="
  local missing=0
  for p in "${PACKAGES[@]}"; do
    dpkg -s "$p" >/dev/null 2>&1 || { echo "MISSING package $p"; missing=1; }
  done
  [ "$missing" = 0 ] && echo "ok  Ubuntu packages"
  if swift --version >/dev/null 2>&1; then
    echo "ok  $(swift --version 2>&1 | grep 'Swift version')"
  else
    echo "MISSING Swift (or it does not start)"
  fi
  if [ -x "$HOME/.local/bin/xtool" ] && xtool --help 2>&1 | grep -q "Cross-platform Xcode replacement"; then
    echo "ok  xtool"
  else
    echo "MISSING xtool (or it does not start)"
  fi
  # grep without -q: with pipefail, -q closes the pipe early and xtool exits with SIGPIPE
  if xtool sdk status 2>/dev/null | grep "is installed" >/dev/null; then
    echo "ok  iOS SDK"
  else
    echo "..  iOS SDK not prepared yet: xtool sdk install /mnt/c/Users/<user>/Downloads/Xcode_<version>.xip"
  fi
  if xtool auth status 2>/dev/null | grep "Logged in" >/dev/null; then
    echo "ok  Apple ID connected"
  else
    echo "..  Apple ID not connected: xtool auth login --mode password"
  fi
  if [ -n "${USBMUXD_SOCKET_ADDRESS:-}" ]; then
    echo "ok  iPhone through the Windows Apple Devices app ($USBMUXD_SOCKET_ADDRESS)"
  else
    echo "..  USBMUXD_SOCKET_ADDRESS not set in ~/.profile"
  fi
}

case "${1:-all}" in
  system) part_system ;;
  swift) part_swift ;;
  xtool) part_xtool ;;
  check) part_check ;;
  all) part_system; part_swift; part_xtool; part_check ;;
  *) echo "Unknown part: $1 (use system, swift, xtool, check or all)"; exit 1 ;;
esac
