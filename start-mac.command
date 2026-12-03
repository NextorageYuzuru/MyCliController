#!/bin/zsh
# macOS 啟動：在背景啟動伺服器並開啟 App 視窗（相當於 Windows 的 start.vbs）。
# 雙擊執行；啟動後這個終端機視窗可以直接關掉。
# 加上 --debug 會在前景執行並顯示 log（相當於 start-debug.cmd）。
cd "$(dirname "$0")" || exit 1
export PATH="$HOME/.local/bin:$HOME/.claude/local:/opt/homebrew/bin:/usr/local/bin:$PATH"
NODE="$(command -v node)"
if [ -z "$NODE" ]; then
  osascript -e 'display alert "找不到 Node.js" message "請先安裝 Node.js 18 以上（例如 brew install node）。"'
  exit 1
fi
if [ "$1" = "--debug" ]; then
  exec "$NODE" server.js --keep-alive
fi
nohup "$NODE" server.js >/dev/null 2>&1 &
disown
# 關掉自己這個終端機視窗（只有從 Finder 雙擊開出來的才關）
if [ "$TERM_PROGRAM" = "Apple_Terminal" ] && [ -z "$1" ]; then
  (sleep 1; osascript -e 'tell application "Terminal" to close (every window whose name contains "start-mac.command")' >/dev/null 2>&1) &
fi
