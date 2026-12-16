#!/bin/bash
# F1 Card Index — the radar's Fanatics pass, run from this Mac.
#
# Fanatics' sales-history API refuses GitHub's servers (HTTP 403 on every request), so the
# GitHub radar skips Fanatics and this job runs it from home every 6 hours instead
# (installed by tools/install_fanatics_job.sh as a launchd agent).
#
# The database key is read from the macOS Keychain, never from a file. Store it once with:
#   security add-generic-password -s f1ci-supabase-service -a f1cardindex -w
# (it prompts for the value: paste the service_role key from Supabase → Project Settings → API).
# Without the key the job logs a line and exits without writing anything.
set -u
RADAR="$HOME/.f1ci-radar"                       # a dedicated checkout; never your working copy
PY="${F1CI_PYTHON:-/Library/Frameworks/Python.framework/Versions/3.13/bin/python3}"
echo "=== $(date '+%Y-%m-%d %H:%M:%S') fanatics pass"

KEY=$(/usr/bin/security find-generic-password -s f1ci-supabase-service -w 2>/dev/null) || {
  echo "no key in the Keychain (service f1ci-supabase-service) — nothing fetched or written"; exit 0; }

if [ -d "$RADAR/.git" ]; then
  /usr/bin/git -C "$RADAR" fetch -q --depth 1 origin main && /usr/bin/git -C "$RADAR" reset -q --hard origin/main
else
  /usr/bin/git clone -q --depth 1 https://github.com/curatorofspeed/F1.git "$RADAR"
fi || { echo "could not update the radar checkout — skipping this pass"; exit 0; }

export SUPABASE_URL="https://xvpvvzvmozusfvyebvyq.supabase.co" SUPABASE_SERVICE_KEY="$KEY"
"$PY" "$RADAR/.github/workflows/f1_radar_worker.py" --only fanatics 2>&1 | grep --line-buffered -vE '\[fanatics\] [a-z]+: 0 sales$'
echo "=== done $(date '+%H:%M:%S')"
