# KhetRaah integrations

The PWA discovers enabled services at runtime. Farmers do not configure providers. An operator chooses a deployment, and an individual farmer still decides whether to share a question, photos or town name. These are pilot integrations. They do not grant real partner approvals or change the release gates.

## 1. Choose where AI runs

| API environment | Behavior |
| --- | --- |
| `KHETRAAH_AI_PROVIDER=auto` (default) | Prefer Sarvam when `SARVAM_API_KEY` is present. Otherwise use a named `OLLAMA_MODEL`, if set. |
| `KHETRAAH_AI_PROVIDER=ollama` | Only use an installed local model on the API machine. No Sarvam requests, including voice. **Listen** can still read answers with the device's own speech engine on tap. |
| `KHETRAAH_AI_PROVIDER=sarvam` | Use Sarvam for chat, vision and voice when configured and approved. |
| `KHETRAAH_AI_PROVIDER=disabled` | No remote inference; planning, weather and on-device comparisons remain separate. |

Without hosted voice, tap-to-listen uses a voice that the browser reports as installed on the device (`localService`) for the same language, if there is one. KhetRaah sends nothing for it, but the device's speech engine is outside KhetRaah's control, so set `KHETRAAH_DEVICE_VOICE=0` to turn it off for a deployment. It never plays automatically and is never used as a fallback after a Sarvam error.

For a local demonstration, install [Ollama](https://ollama.com/), review the model's licensing and hardware requirements, and install a compatible model. For example, to explicitly download a vision-capable model and use it for the demo:

```bash
ollama pull gemma3:4b
uv run --locked python scripts/demo.py --ollama gemma3:4b
```

Without `--ollama`, the demo uses Sarvam when `SARVAM_API_KEY` is set in your environment or the repository's `.env`, unless you pass `--no-sarvam`. Otherwise it checks up to eight installed tags and prefers one advertising vision capability. It never pulls a model automatically. In the normal API, set `OLLAMA_MODEL` to the exact installed tag instead. Restart the API and refresh the browser after changing providers. Existing consent for one processor does not authorize another.

The adapter calls `http://127.0.0.1:11434/api/show` and `/api/chat` directly without environment proxies or redirects. It rejects cloud-tagged and remote-backed models. For a strictly offline installation, also configure the Ollama daemon with `OLLAMA_NO_CLOUD=1`. Only models advertising `completion` are eligible, and photos require `vision`. Text-only models leave image size and brightness comparisons on the device. Model output is advisory; no model can dispatch workers. There is no automatic cloud retry. Availability checks are not a guarantee of answer quality or throughput.

## 2. Choose a work date using weather

Use **Check weather** in chat or beside a work date. A search sends a public town name to Open-Meteo's Indian geocoding search, then a selection sends rounded coordinates (two decimal places) for a seven-day forecast. KhetRaah never requests GPS permission for this. Farmer identifiers, chat content and crew records are not part of the weather query. A selected town is a reference point, not proof a particular crew operates there.

Forecast values are maximum daily precipitation probability (%), total precipitation (mm) and maximum daily air temperature (°C). Days use Indian Standard Time. The displayed retrieval time is not the forecast model run time. A dash means missing data, **not zero**. Invalid units and stale or incomplete date ranges are rejected. After one hour or a change of day, refresh before choosing a date. Crew availability uses the pilot ledger; selecting a date never authorizes work or payment.

The hosted endpoint is for non-commercial evaluation, subject to [Open-Meteo terms](https://open-meteo.com/en/terms), [pricing and usage limits](https://open-meteo.com/en/pricing) and [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Forecasts: [Open-Meteo](https://open-meteo.com/); town data: [GeoNames](https://www.geonames.org/). Values are normalized for display. Obtain the necessary plan, source approval and privacy review before any commercial deployment. The development registry's `open_meteo` and `ollama_local` entries are synthetic, revocable and absent by default in preproduction and production.

## 3. Connect a server or Node-RED

In **Operations → Integrations** change the headcount and preview seven days of capacity. Download JSON for a one-off export. The preview uses the signed operations session and works even when external automation is off.

For automated access on a normal API deployment, configure `KHETRAAH_CAPACITY_KEY` in the API environment with a new high-entropy, printable ASCII secret (at least 32 characters). Use a separate secret, never an invite, session secret or provider key. Keep it server-side; never put it in a URL, browser bundle, flow export or Git. Use HTTPS outside loopback. Restart the API to disable or rotate it. It is a single read-only integration credential, not per-client OAuth. The isolated demo deliberately ignores this variable.

- Discovery: `GET /api/v1/integrations` on the API origin. No credential is required; it describes the contract, not the records.
- Schema: `/openapi.json`. Interactive API docs: `/docs` on the API origin.
- Feed: `GET /api/v1/integrations/capacity?workers=3&days=7`. Optional `start=YYYY-MM-DD` in India, default today. The entire window must fit within today and the next 29 days. `workers` is 1–999, default 1.
- Header: `X-KhetRaah-Key`. A browser session is not a substitute. Missing/invalid key: 401. Disabled feed: 503. Closed policy: 403. Invalid window: 422.
- Each dated region row includes remaining headcount, the largest single available crew and the lowest daily wage and estimate in integer paise for **one crew** covering that headcount. `null` means no single crew can meet the request. Only accepted requests consume capacity. This is neither a quote guarantee nor a booking endpoint. The feed excludes personal information, crew names, individual jobs, chats and media.

A server using Python and HTTPX can read the same feed:

```python
import os
import httpx

base = os.environ['KHETRAAH_API_URL'].rstrip('/')
response = httpx.get(
    f'{base}/api/v1/integrations/capacity',
    params={'workers': 3, 'days': 7},
    headers={'X-KhetRaah-Key': os.environ['KHETRAAH_CAPACITY_KEY']},
    timeout=10,
)
response.raise_for_status()
for row in response.json()['rows']:
    print(row['day'], row['region'], row['workers_remaining'])
```

For [Node-RED](https://nodered.org/), import [capacity-flow.json](../apps/web/public/capacity-flow.json) using **Menu → Import**. Set `KHETRAAH_API_URL` to the trusted API origin without a trailing slash (e.g. `http://127.0.0.1:8080` if running on the same host) and `KHETRAAH_CAPACITY_KEY` in the Node-RED runtime. Deploy, click **Check workers**, and inspect the debug payload. The inject node's numeric payload sets the headcount. There are no scheduled requests or write operations. Ensure the runtime and debug output are accessible only to authorized operators.
