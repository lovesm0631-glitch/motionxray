#!/bin/bash
set -u
cd "$(dirname "$0")/.." || exit 1
# Optional: extra shared-library folders for headless Chromium on minimal Linux images.
# Set MOTIONXRAY_LD_LIBRARY_PATH (colon-separated) only when your system needs it.
if [ -n "${MOTIONXRAY_LD_LIBRARY_PATH:-}" ]; then
  export LD_LIBRARY_PATH="${MOTIONXRAY_LD_LIBRARY_PATH}${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi
PORT=${PORT:-$((8180 + RANDOM % 200))}
mkdir -p test-out
PORT="$PORT" node tests/dev-server.mjs > test-out/dev-server.log 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
READY=0
for _ in $(seq 1 60); do
  if curl -sf -o /dev/null "http://127.0.0.1:${PORT}/"; then READY=1; break; fi
  sleep 0.25
done
if [ "$READY" != "1" ]; then
  echo "dev server did not start on port ${PORT}" >&2
  cat test-out/dev-server.log >&2
  kill $SRV 2>/dev/null
  exit 1
fi
echo "dev server ready on ${PORT}"
BASE_URL="http://127.0.0.1:${PORT}" python3 -u "$@"
CODE=$?
kill $SRV 2>/dev/null
exit $CODE
