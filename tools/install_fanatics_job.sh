#!/bin/bash
# Installs (or reinstalls) the launchd agent that runs tools/fanatics_local.sh every 6 hours.
#   bash tools/install_fanatics_job.sh            install / update
#   bash tools/install_fanatics_job.sh --remove   stop it and remove it
# Logs: ~/Library/Logs/f1ci-fanatics.log
set -eu
LABEL=com.f1cardindex.fanatics
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
SCRIPT="$(cd "$(dirname "$0")" && pwd)/fanatics_local.sh"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
if [ "${1:-}" = "--remove" ]; then rm -f "$PLIST"; echo "removed $LABEL"; exit 0; fi
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$SCRIPT</string></array>
  <key>StartInterval</key><integer>21600</integer>
  <key>RunAtLoad</key><false/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/f1ci-fanatics.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/f1ci-fanatics.log</string>
</dict></plist>
PL
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "installed $LABEL — runs every 6 hours; log: ~/Library/Logs/f1ci-fanatics.log"
