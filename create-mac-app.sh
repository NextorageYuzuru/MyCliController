#!/bin/zsh
# 在 ~/Applications 建立「Claude CLI Controller.app」（相當於 Windows 的 create-shortcut.ps1）。
# 之後可以從 Launchpad／Spotlight 開啟，或拖到 Dock。
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
APP="$HOME/Applications/Claude CLI Controller.app"
mkdir -p "$HOME/Applications"
rm -rf "$APP"
# AppleScript 小程式：在背景啟動伺服器（伺服器會自己開視窗），不留終端機視窗
osacompile -o "$APP" -e "do shell script \"cd \" & quoted form of \"$DIR\" & \" && PATH=\$HOME/.local/bin:\$HOME/.claude/local:/opt/homebrew/bin:/usr/local/bin:\$PATH nohup node server.js >/dev/null 2>&1 &\""
# 圖示：用 public/icon-512.png（有的話）轉成 .icns
PNG="$(ls "$DIR"/public/icon*512*.png 2>/dev/null | head -1)"
if [ -n "$PNG" ]; then
  T="$(mktemp -d)"; mkdir "$T/icon.iconset"
  for s in 16 32 128 256 512; do
    sips -z $s $s "$PNG" --out "$T/icon.iconset/icon_${s}x${s}.png" >/dev/null
    sips -z $((s*2)) $((s*2)) "$PNG" --out "$T/icon.iconset/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$T/icon.iconset" -o "$APP/Contents/Resources/applet.icns"
  # 新版 osacompile 的預設圖示放在 Assets.car，拿掉才會用上面的 applet.icns
  rm -f "$APP/Contents/Resources/Assets.car"
  /usr/libexec/PlistBuddy -c "Delete :CFBundleIconName" "$APP/Contents/Info.plist" 2>/dev/null || true
  codesign --force -s - "$APP" 2>/dev/null || true
  touch "$APP"
  rm -rf "$T"
fi
echo "已建立：$APP"
