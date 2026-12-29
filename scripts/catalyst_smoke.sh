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
curl --fail --silent --show-error --retry 30 --retry-connrefused --retry-delay 2 "$base/start" -o "$tmp/start.html"
curl --fail --silent --show-error "$base/api/v1/assistant/ui" -o "$tmp/ui.json"
python - "$tmp/ui.json" <<'PY'
import json
import sys

with open(sys.argv[1], encoding="utf-8") as f:
    result = json.load(f)
assert result["demo"] == [], "Local demo credentials must not be exposed"
assert result["enabled"] is False, "AI provider must be opt-in"
PY
test "$(curl -s -o /dev/null -w '%{http_code}' "$base/home")" = 307
test "$(curl -s -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -d '{"invite_code":"KHED-FARMER-01"}' "$base/api/v1/auth/session")" = 401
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
test "$(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $cookie" "$base/home")" = 200
test "$(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $cookie" "$base/ops")" = 307
echo "Hosted demo smoke tests passed"
