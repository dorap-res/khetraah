"""Run a synthetic, invite-only AppSail demo; never use public local-demo credentials."""

import json
import os
import secrets
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

DEV_SECRET = "khetraah-pilot-dev-session-secret-change-me"


def runtime_env(invites_file: Path) -> dict[str, str]:
    env = os.environ.copy()
    secret = env.get("SESSION_SIGNING_SECRET") or secrets.token_hex(32)
    if len(secret.strip()) < 32 or secret == DEV_SECRET:
        raise ValueError("SESSION_SIGNING_SECRET must be a private random value of 32+ characters")
    env.update(
        APP_ENV="hosted-demo",
        KHETRAAH_ENV_FILE="",
        KHETRAAH_LOCAL_DEMO="0",
        SESSION_COOKIE_SECURE="true",
        SESSION_SIGNING_SECRET=secret,
        PILOT_INVITES_FILE=str(invites_file),
    )
    identities = {
        "KHETRAAH_FARMER_INVITE": {
            "actor_id": "farmer_pilot_001",
            "display_name": "Synthetic farmer",
            "location": "Khed demo",
            "role": "FARMER",
        },
        "KHETRAAH_OPS_INVITE": {
            "actor_id": "ops_dpo_khed",
            "display_name": "Synthetic operations reviewer",
            "location": "Khed demo",
            "role": "OPS",
        },
    }
    invites = {}
    for name, identity in identities.items():
        code = env.pop(name, "").strip().upper()
        if not code:
            continue
        if len(code) < 24 or code in invites or code.startswith("KHED-"):
            raise ValueError("Hosted-demo invites must be distinct private random codes (24+ characters)")
        invites[code] = identity
    invites_file.write_text(json.dumps(invites), encoding="utf-8")
    invites_file.chmod(0o600)
    return env


def stop_processes(processes: list[subprocess.Popen]) -> None:
    for process in reversed(processes):
        if process.poll() is None:
            process.terminate()
    for process in reversed(processes):
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def main() -> int:
    processes: list[subprocess.Popen] = []

    def stop(_signum: int, _frame: object) -> None:
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    with tempfile.TemporaryDirectory(prefix="khetraah-demo-") as directory:
        env = runtime_env(Path(directory) / "invites.json")
        web_env = {
            name: env[name]
            for name in ("PATH", "HOME", "LANG", "SESSION_SIGNING_SECRET", "SESSION_COOKIE_SECURE")
            if name in env
        }
        web_env.update(
            APP_ENV="hosted-demo",
            KHETRAAH_ENV_FILE="",
            NODE_ENV="production",
            NEXT_TELEMETRY_DISABLED="1",
            HOSTNAME="0.0.0.0",
            PORT="9000",
        )
        try:
            api = subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "uvicorn",
                    "khetraah_api.main:app",
                    "--host",
                    "127.0.0.1",
                    "--port",
                    "8080",
                    "--workers",
                    "1",
                ],
                env=env,
            )
            processes.append(api)
            for _ in range(100):
                if api.poll() is not None:
                    return 1
                try:
                    with urllib.request.urlopen(
                        "http://127.0.0.1:8080/health/live", timeout=1
                    ) as response:
                        if response.status == 200:
                            break
                except OSError:
                    time.sleep(0.2)
            else:
                raise RuntimeError("FastAPI did not become healthy")
            web = subprocess.Popen(
                ["node", "/app/web/server.js"], cwd="/app/web", env=web_env
            )
            processes.append(web)
            while all(process.poll() is None for process in processes):
                time.sleep(0.5)
            return 1
        finally:
            stop_processes(processes)


if __name__ == "__main__":
    sys.exit(main())
