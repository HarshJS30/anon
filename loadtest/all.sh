#!/usr/bin/env bash
# Full benchmark: classifier on, then classifier off (PII masking only).
set -euo pipefail
cd "$(dirname "$0")"
STAGES=${STAGES:-10x20,25x20,50x20,100x20}
TOXICITY_DISABLED=false docker compose up -d --build --wait
node stages.js --label classifier-on --stages "$STAGES"
TOXICITY_DISABLED=true docker compose up -d --wait backend1 backend2 backend3 lb
node stages.js --label classifier-off --stages "$STAGES"
