#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
pid=
cleanup(){ if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; fi; rm -rf "$tmp"; }
trap cleanup EXIT
openssl req -x509 -newkey rsa:2048 -keyout "$tmp/key.pem" -out "$tmp/cert.pem" -days 1 -nodes -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1' >/dev/null 2>&1
export MADADMESH_FIXTURE_KEY="$tmp/key.pem" MADADMESH_FIXTURE_CERT="$tmp/cert.pem"
export MADADMESH_BROWSER_PORT="${MADADMESH_BROWSER_PORT:-6287}"
export MADADMESH_UI_ORIGIN="https://127.0.0.1:$MADADMESH_BROWSER_PORT"
node tests/browser-worker-fixture.mjs >"$tmp/server.log" 2>&1 &
pid=$!
for i in $(seq 1 50); do
 if curl -kfSs "$MADADMESH_UI_ORIGIN/api/release" >/dev/null 2>&1; then break; fi
 if ! kill -0 "$pid" 2>/dev/null; then cat "$tmp/server.log"; exit 1; fi
 sleep .2
done
curl -kfSs "$MADADMESH_UI_ORIGIN/api/release" >/dev/null
if [ "${MADADMESH_PHASE4_ONLY:-0}" = 1 ]; then
 python tests/phase4-usability-regression.py || { cat "$tmp/server.log"; exit 1; }
 exit 0
fi
python tests/browser-workflow-regression.py || { cat "$tmp/server.log"; exit 1; }
if [ "${MADADMESH_API_ONLY:-0}" != 1 ]; then python tests/donation-public-ui-regression.py; fi
