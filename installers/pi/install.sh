#!/bin/sh
# KATINET for Raspberry Pi — per-user install (no sudo).
# System-wide alternative: sudo apt install ./katinet_0.2.0_arm64.deb
set -eu
SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/.local/share/katinet"
BIN="$HOME/.local/bin"
mkdir -p "$DEST/app" "$BIN" "$HOME/.local/share/applications" \
         "$HOME/.local/share/icons/hicolor/256x256/apps"
cp "$SRC"/app/index.html "$SRC"/app/wallet.js "$SRC"/app/extensions.js "$DEST/app/"
cp "$SRC/katinet-server.py" "$DEST/"
cp "$SRC/katinet.png" "$HOME/.local/share/icons/hicolor/256x256/apps/katinet.png"
printf '#!/bin/sh\nexec python3 "%s/katinet-server.py" "$@"\n' "$DEST" > "$BIN/katinet"
chmod +x "$BIN/katinet"
cat > "$HOME/.local/share/applications/katinet.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=KATINET
Comment=Katinternet (KATI) browser for KAT domains (testnet)
Exec=$BIN/katinet
Icon=katinet
Terminal=true
Categories=Network;WebBrowser;
EOF
echo "KATINET installed. Run: katinet   (ensure ~/.local/bin is on PATH)"
echo "Or launch KATINET from the desktop menu. Testnet only."
