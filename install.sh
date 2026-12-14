#!/usr/bin/env bash
set -euo pipefail

SLUG="purrclip"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SHARE="${XDG_DATA_HOME:-$HOME/.local/share}"
APPS_DIR="$SHARE/applications"
ICONS_DIR="$SHARE/icons/hicolor"
PIXMAPS_DIR="$SHARE/pixmaps"
BIN_DIR="$HOME/.local/bin"
APP_DIR="$SHARE/$SLUG"

say() { printf '%s\n' "$*"; }

refresh_menus() {
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true
  fi
  if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t "$ICONS_DIR" >/dev/null 2>&1 || true
  fi
}

if [ "${1:-}" = "--uninstall" ] || [ "${1:-}" = "-u" ]; then
  rm -rf "$APP_DIR"
  rm -f "$BIN_DIR/$SLUG" "$APPS_DIR/$SLUG.desktop" "$PIXMAPS_DIR/$SLUG.png"
  rm -f "$ICONS_DIR"/*/apps/"$SLUG".png
  refresh_menus
  say "PurrClip removed from the app menu."
  say "Your clips are still in ~/.config/PurrClip"
  exit 0
fi

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  say "Node.js and npm are needed. Install them first, for example: sudo pacman -S nodejs npm"
  exit 1
fi

if ! command -v gpu-screen-recorder >/dev/null 2>&1; then
  say "Note: gpu-screen-recorder is missing. PurrClip needs it to record clips."
  say "Install it with: sudo pacman -S gpu-screen-recorder"
fi

if ! command -v ffmpeg >/dev/null 2>&1; then
  say "Note: ffmpeg is missing. PurrClip needs it for clip thumbnails."
fi

say "Installing PurrClip to $APP_DIR"
mkdir -p "$APP_DIR" "$BIN_DIR" "$APPS_DIR" "$ICONS_DIR/512x512/apps" "$ICONS_DIR/256x256/apps" "$PIXMAPS_DIR"

rm -rf "$APP_DIR/src" "$APP_DIR/assets"
cp -a "$SRC/src" "$SRC/assets" "$SRC/package.json" "$APP_DIR/"
if [ -f "$SRC/package-lock.json" ]; then cp -f "$SRC/package-lock.json" "$APP_DIR/"; fi
if [ -f "$SRC/README.md" ]; then cp -f "$SRC/README.md" "$APP_DIR/"; fi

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
  say "Electron is missing. Run npm install in $SRC and try again."
  exit 1
fi

cp -f "$SRC/assets/icon.png" "$ICONS_DIR/512x512/apps/$SLUG.png"
cp -f "$SRC/assets/icon.png" "$ICONS_DIR/256x256/apps/$SLUG.png"
cp -f "$SRC/assets/icon.png" "$PIXMAPS_DIR/$SLUG.png"

cat > "$BIN_DIR/$SLUG" <<EOF
#!/usr/bin/env bash
exec "$APP_DIR/node_modules/.bin/electron" "$APP_DIR" --no-sandbox "\$@"
EOF
chmod +x "$BIN_DIR/$SLUG"

cat > "$APPS_DIR/$SLUG.desktop" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=PurrClip
GenericName=Clipboard History
Comment=Clipboard history for Linux
Exec=$BIN_DIR/$SLUG
TryExec=$BIN_DIR/$SLUG
Icon=$SLUG
Terminal=false
Categories=Utility;
Keywords=clipboard;paste;history;copy;
StartupNotify=false
StartupWMClass=PurrClip
EOF

refresh_menus

say "Done. PurrClip is in your app menu and in your file searcher."
say "Start it with: purrclip"
if ! printf '%s' "$PATH" | grep -q "$BIN_DIR"; then
  say "Add $BIN_DIR to your PATH to run the purrclip command."
fi
say "To remove it again: ./install.sh --uninstall"
