#!/usr/bin/env bash
set -euo pipefail

SLUG="purrclip"
REPO_URL="https://github.com/endclosure/Purrclip.git"
REPO_URL_RAW="https://raw.githubusercontent.com/endclosure/Purrclip/main"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]:-}")" 2>/dev/null && pwd || pwd)"
SHARE="${XDG_DATA_HOME:-$HOME/.local/share}"
APPS_DIR="$SHARE/applications"
ICONS_DIR="$SHARE/icons/hicolor"
PIXMAPS_DIR="$SHARE/pixmaps"
BIN_DIR="$HOME/.local/bin"
APP_DIR="$SHARE/$SLUG"
TMP_DIR=""

say() { printf '%s\n' "$*"; }
fail() { say "$*"; exit 1; }

have() {
  command -v "$1" >/dev/null 2>&1
}

run_root() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  elif have sudo; then
    sudo "$@"
  elif have doas; then
    doas "$@"
  else
    fail "Root access is needed to install packages. Run this script as root or install sudo."
  fi
}

detect_pm() {
  if have pacman; then
    printf '%s\n' pacman
  elif have apt-get; then
    printf '%s\n' apt
  elif have dnf; then
    printf '%s\n' dnf
  elif have zypper; then
    printf '%s\n' zypper
  elif have apk; then
    printf '%s\n' apk
  elif have xbps-install; then
    printf '%s\n' xbps
  fi
}

apt_updated=0

apt_refresh() {
  if [ "$apt_updated" -eq 0 ]; then
    run_root env DEBIAN_FRONTEND=noninteractive apt-get update
    apt_updated=1
  fi
}

install_packages() {
  [ "$#" -gt 0 ] || return 0
  say "Installing $*"
  case "$PM" in
    pacman)
      run_root pacman -S --needed --noconfirm "$@"
      ;;
    apt)
      apt_refresh
      run_root env DEBIAN_FRONTEND=noninteractive apt-get install -y "$@"
      ;;
    dnf)
      run_root dnf install -y "$@"
      ;;
    zypper)
      run_root zypper --non-interactive install "$@"
      ;;
    apk)
      run_root apk add "$@"
      ;;
    xbps)
      run_root xbps-install -Sy "$@"
      ;;
    *)
      fail "No supported package manager found. Install these packages first: $*"
      ;;
  esac
}

install_dependencies() {
  local missing=()
  if ! have git; then missing+=(git); fi
  if ! have node; then missing+=(nodejs); fi
  if ! have npm; then missing+=(npm); fi
  if ! have ffmpeg || ! have ffprobe; then missing+=(ffmpeg); fi
  if ! have curl; then missing+=(curl); fi
  if [ "${#missing[@]}" -gt 0 ] || ! have gpu-screen-recorder; then
    PM="$(detect_pm)"
    [ -n "$PM" ] || fail "No supported package manager found. Install git, nodejs, npm, ffmpeg, curl and gpu-screen-recorder first."
  fi
  if [ "${#missing[@]}" -gt 0 ]; then
    install_packages "${missing[@]}"
  fi
  if have gpu-screen-recorder; then
    return 0
  fi
  case "$PM" in
    apt)
      apt_refresh
      if apt-cache show gpu-screen-recorder-cli >/dev/null 2>&1; then
        install_packages gpu-screen-recorder-cli
      elif apt-cache show gpu-screen-recorder >/dev/null 2>&1; then
        install_packages gpu-screen-recorder
      else
        fail "gpu-screen-recorder is not in your apt repositories. Add a source for it or install it from source, then run this script again."
      fi
      ;;
    dnf)
      if dnf list --available gpu-screen-recorder >/dev/null 2>&1; then
        install_packages gpu-screen-recorder
      else
        fail "gpu-screen-recorder is not in your dnf repositories. Enable a source for it or install it from source, then run this script again."
      fi
      ;;
    *)
      install_packages gpu-screen-recorder
      ;;
  esac
  have gpu-screen-recorder || fail "gpu-screen-recorder did not install. Install it first, then run this script again."
}

cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then rm -rf "$TMP_DIR"; fi
}
trap cleanup EXIT

refresh_menus() {
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true
  fi
  if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t "$ICONS_DIR" >/dev/null 2>&1 || true
  fi
}

if [ "${1:-}" = "--uninstall" ] || [ "${1:-}" = "-u" ]; then
  if [ -d "$APP_DIR/clips" ] && [ -n "$(ls -A "$APP_DIR/clips" 2>/dev/null)" ]; then
    mkdir -p "$HOME/purrclip-clips"
    cp -a "$APP_DIR/clips/." "$HOME/purrclip-clips/"
    say "Your clips were copied to $HOME/purrclip-clips"
  fi
  rm -rf "$APP_DIR"
  rm -f "$BIN_DIR/$SLUG" "$APPS_DIR/$SLUG.desktop" "$PIXMAPS_DIR/$SLUG.png"
  rm -f "$ICONS_DIR"/*/apps/"$SLUG".png
  refresh_menus
  say "PurrClip removed from the app menu."
  exit 0
fi

if [ "${1:-}" = "--hyprland-keys" ]; then
  HYPR_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/hypr"
  [ -d "$HYPR_DIR" ] || fail "No Hyprland config folder at $HYPR_DIR."
  LUA_FILE="$HYPR_DIR/hyprland/keybindings.lua"
  if [ -f "$LUA_FILE" ]; then
    if grep -q "$SLUG --save" "$LUA_FILE"; then
      say "The PurrClip keys are already in $LUA_FILE."
      exit 0
    fi
    cp "$LUA_FILE" "$LUA_FILE.backup-$SLUG"
    cat >> "$LUA_FILE" <<EOF

-- PurrClip
hl.bind(
    "SUPER + F10",
    hl.dsp.exec_cmd("$BIN_DIR/$SLUG --save")
)

hl.bind(
    "SUPER + minus",
    hl.dsp.exec_cmd("$BIN_DIR/$SLUG --show")
)
EOF
    say "Added Super+F10 (save a clip) and Super+minus (show the window) to $LUA_FILE."
    say "Log out and back in to use them. The old file is saved as $LUA_FILE.backup-$SLUG."
    exit 0
  fi
  cat > "$HYPR_DIR/purrclip.conf" <<EOF
bind = SUPER, F10, exec, $BIN_DIR/$SLUG --save
bind = SUPER, minus, exec, $BIN_DIR/$SLUG --show
EOF
  if ! grep -q "purrclip.conf" "$HYPR_DIR/hyprland.conf" 2>/dev/null; then
    printf '\nsource = %s/purrclip.conf\n' "$HYPR_DIR" >> "$HYPR_DIR/hyprland.conf"
  fi
  if command -v hyprctl >/dev/null 2>&1; then hyprctl reload >/dev/null 2>&1 || true; fi
  say "Added Super+F10 (save a clip) and Super+minus (show the window) to Hyprland."
  say "They are in $HYPR_DIR/purrclip.conf."
  exit 0
fi

install_dependencies

if [ ! -f "$SRC/src/main.js" ]; then
  TMP_DIR="$(mktemp -d)"
  say "Downloading PurrClip from GitHub"
  git clone --depth 1 "$REPO_URL" "$TMP_DIR/purrclip" >/dev/null 2>&1 || fail "Could not download PurrClip from GitHub."
  SRC="$TMP_DIR/purrclip"
fi

say "Installing PurrClip to $APP_DIR"
mkdir -p "$APP_DIR" "$BIN_DIR" "$APPS_DIR" "$ICONS_DIR/512x512/apps" "$ICONS_DIR/256x256/apps" "$PIXMAPS_DIR"

rm -rf "$APP_DIR/src" "$APP_DIR/assets"
cp -a "$SRC/src" "$SRC/assets" "$SRC/package.json" "$APP_DIR/"
if [ -f "$SRC/package-lock.json" ]; then cp -f "$SRC/package-lock.json" "$APP_DIR/"; fi
if [ -f "$SRC/README.md" ]; then cp -f "$SRC/README.md" "$APP_DIR/"; fi
if [ -f "$SRC/install.sh" ]; then cp -f "$SRC/install.sh" "$APP_DIR/"; fi
mkdir -p "$APP_DIR/clips"

if [ -d "$SRC/node_modules/electron/dist" ]; then
  say "Copying Electron"
  rm -rf "$APP_DIR/node_modules"
  cp -a "$SRC/node_modules" "$APP_DIR/node_modules"
elif [ ! -d "$APP_DIR/node_modules/electron/dist" ]; then
  say "Downloading Electron, this can take a minute"
  ( cd "$APP_DIR" && npm install --no-audit --no-fund )
  if [ ! -d "$APP_DIR/node_modules/electron/dist" ]; then
    ( cd "$APP_DIR/node_modules/electron" && node install.js )
  fi
fi

if [ ! -x "$APP_DIR/node_modules/.bin/electron" ]; then
  fail "Electron is missing. Run npm install in the source folder and try again."
fi

cp -f "$SRC/assets/icon.png" "$ICONS_DIR/512x512/apps/$SLUG.png"
cp -f "$SRC/assets/icon.png" "$ICONS_DIR/256x256/apps/$SLUG.png"
cp -f "$SRC/assets/icon.png" "$PIXMAPS_DIR/$SLUG.png"

cat > "$BIN_DIR/$SLUG" <<EOF
#!/usr/bin/env bash
if [ "\${1:-}" = "--update" ]; then
  echo "Updating PurrClip from GitHub"
  exec bash -c 'curl -fsSL $REPO_URL_RAW/install.sh | bash'
fi
exec "$APP_DIR/node_modules/.bin/electron" "$APP_DIR" --no-sandbox "\$@"
EOF
chmod +x "$BIN_DIR/$SLUG"

cat > "$APPS_DIR/$SLUG.desktop" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=PurrClip
GenericName=Game Clip Recorder
Comment=Save clips of your games on Linux
Exec=$BIN_DIR/$SLUG
TryExec=$BIN_DIR/$SLUG
Icon=$SLUG
Terminal=false
Categories=Utility;
Keywords=clip;game;record;replay;capture;
StartupNotify=false
StartupWMClass=PurrClip
EOF

refresh_menus

say "Done. PurrClip is in your app menu and in your file searcher."
say "Clips go to $APP_DIR/clips"
say "Start it with: purrclip"
say "Update it later with: purrclip --update"
say "On Hyprland, run ./install.sh --hyprland-keys to make the keys work in every app."
if ! printf '%s' "$PATH" | grep -q "$BIN_DIR"; then
  say "Add $BIN_DIR to your PATH to run the purrclip command."
fi
say "To remove it again: ./install.sh --uninstall"
