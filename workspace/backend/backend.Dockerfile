# syntax=docker/dockerfile:1
FROM python:3.12-slim

WORKDIR /app

# System deps for psycopg2
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

# Install Python dependencies
COPY requirements.txt .
# Muzmesh: uv + a BuildKit cache mount. A requirements change reinstalls from
# the warm cache (~1-2s locally) instead of downloading everything again with pip
# (~68s cold here). See muzmesh/BENCHMARKS.md.
COPY --from=ghcr.io/astral-sh/uv:0.8 /uv /bin/uv
RUN --mount=type=cache,target=/root/.cache/uv \
    uv pip install --system -r requirements.txt

# Production uses Browser Fabric (cloud) via BROWSERFABRIC_API_KEY — all
# browser operations are proxied via REST API, no local Chromium needed.
# For local-browser dev mode, install playwright and run
# `playwright install chromium`.

# Copy application code
COPY . .

RUN chmod +x entrypoint.sh

ENV PYTHONPATH=/app

EXPOSE 8000
ENTRYPOINT ["./entrypoint.sh"]
