#!/usr/bin/env bash
set -euo pipefail
image="${1:?Provide the built demo image tag}"
invite="$(openssl rand -hex 24)"
container="$(docker run -d -p 127.0.0.1:9000:9000 -e "KHETRAAH_FARMER_INVITE=$invite" "$image")"
tmp="$(mktemp -d)"
cleanup() {
  docker logs "$container" >&2 || true
  docker rm -f "$container" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
base=http://127.0.0.1:9000
# The API starts first and the PWA may reset connections during startup. Wait
# for an actual HTTP success, but fail immediately if the container exits.
ready=false
for attempt in $(seq 1 45); do
  if curl --fail --silent --show-error --connect-timeout 2 --max-time 5 \
    "$base/start" -o "$tmp/start.html" 2>"$tmp/readiness.err"; then
    ready=true
    break
  fi
  if [[ "$(docker inspect --format '{{.State.Running}}' "$container")" != true ]]; then
    echo "Demo container exited before becoming ready" >&2
    exit 1
  fi
  sleep 2
done
if [[ "$ready" != true ]]; then
  echo "Demo readiness deadline exceeded" >&2
  cat "$tmp/readiness.err" >&2
  exit 1
fi
echo "Demo web server is ready"

expect_status() {
  local want="$1" actual
  shift
  actual="$(curl --silent --show-error --max-time 20 -o /dev/null -w '%{http_code}' "$@")"
  if [[ "$actual" != "$want" ]]; then
    printf 'Expected HTTP %s, got %s\n' "$want" "$actual" >&2
    return 1
  fi
}
curl --fail --silent --show-error "$base/api/v1/assistant/ui" -o "$tmp/ui.json"
python - "$tmp/ui.json" <<'PY'
import json
import sys

with open(sys.argv[1], encoding="utf-8") as f:
    result = json.load(f)
assert result["demo"] == [], "Local demo credentials must not be exposed"
assert result["enabled"] is False, "AI provider must be opt-in"
PY
expect_status 307 "$base/home"
expect_status 401 -H 'Content-Type: application/json' -d '{"invite_code":"KHED-FARMER-01"}' "$base/api/v1/auth/session"
curl --fail --silent --show-error -D "$tmp/headers" -o "$tmp/session.json" \
  -H 'Content-Type: application/json' \
  -d "{\"invite_code\":\"$invite\"}" "$base/api/v1/auth/session"
cookie="$(python - "$tmp/headers" <<'PY'
import sys

with open(sys.argv[1], encoding="utf-8") as headers:
    for line in headers:
        if line.lower().startswith("set-cookie: khetraah_session="):
            assert "; secure" in line.lower() and "; httponly" in line.lower()
            print(line.split(":", 1)[1].strip().split(";", 1)[0])
            break
    else:
        raise AssertionError("Missing secure session cookie")
PY
)"
curl --fail --silent --show-error -H "Cookie: $cookie" "$base/api/v1/auth/session" -o /dev/null
expect_status 200 -H "Cookie: $cookie" "$base/home"
expect_status 307 -H "Cookie: $cookie" "$base/ops"
echo "Hosted demo smoke tests passed"
