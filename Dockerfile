# Bundle the PWA and its loopback-only, single-worker FastAPI backend for AppSail.
FROM node:22-bookworm-slim AS web-build
WORKDIR /build
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci
COPY apps/web/ ./
ENV APP_ENV=hosted-demo KHETRAAH_ENV_FILE="" KHETRAAH_STANDALONE=1 \
    API_INTERNAL_URL=http://127.0.0.1:8080 NEXT_TELEMETRY_DISABLED=1
RUN mkdir -p public && npm run build

FROM python:3.12-slim-bookworm
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=web-build /usr/local/bin/node /usr/local/bin/node
COPY pyproject.toml README.md ./
COPY src/ ./src/
RUN pip install --no-cache-dir . && rm -rf /app/src
COPY --from=web-build /build/.next/standalone/ /app/web/
COPY --from=web-build /build/.next/static/ /app/web/.next/static/
COPY --from=web-build /build/public/ /app/web/public/
COPY scripts/catalyst_start.py /app/catalyst_start.py
ENV PYTHONUNBUFFERED=1 NEXT_TELEMETRY_DISABLED=1
EXPOSE 9000
RUN useradd --create-home --uid 10001 khetraah && chown -R khetraah:khetraah /app
USER khetraah
CMD ["python", "/app/catalyst_start.py"]
