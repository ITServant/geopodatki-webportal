#!/usr/bin/env bash
set -euo pipefail

# Usage: ./scripts/ping-stripe-webhook.sh [test|live] [URL] [ENV_FILE]
MODE="${1:-test}"
TARGET_URL="${2:-}"
ENV_FILE="${3:-.env}"

[[ "$MODE" == "test" || "$MODE" == "live" ]] || { echo "Error: First arg must be 'test' or 'live'." >&2; exit 1; }
[[ -f "$ENV_FILE" ]] || { echo "Error: Env file '$ENV_FILE' not found." >&2; exit 1; }

if [[ -z "$TARGET_URL" ]]; then
  ROUTE_FILE="$(find . -maxdepth 7 \( -path "*/api/*webhook*/route.*" -o -path "*/api/*stripe*/route.*" \) -not -path "*/node_modules/*" -not -path "*/.next/*" | head -n 1)"
  if [[ -n "$ROUTE_FILE" ]]; then
    API_PATH="/api${ROUTE_FILE#*/api}"
    API_PATH="${API_PATH%/route.*}"
  else
    API_PATH="/api/checkout/webhook"
  fi
  if [[ "$MODE" == "live" ]]; then
    TARGET_URL="https://geopodatki.si${API_PATH}"
  else
    TARGET_URL="http://localhost:3000${API_PATH}"
  fi
fi

if [[ "$MODE" == "test" ]]; then
  STRIPE_WEBHOOK_SECRET="$(grep -E '^STRIPE_WEBHOOK_SECRET=' "$ENV_FILE" | head -n 1 | cut -d '=' -f2- | tr -d '"' | tr -d "'" | xargs)"
  LIVEMODE="false"
else
  STRIPE_WEBHOOK_SECRET="$(grep -E '^STRIPE_WEBHOOK_SECRET=' "$ENV_FILE" | tail -n 1 | cut -d '=' -f2- | tr -d '"' | tr -d "'" | xargs)"
  LIVEMODE="true"
fi

[[ -n "${STRIPE_WEBHOOK_SECRET:-}" ]] || { echo "Error: STRIPE_WEBHOOK_SECRET not found in $ENV_FILE" >&2; exit 1; }

TIMESTAMP="$(date +%s)"
EVENT_ID="evt_ping_$(openssl rand -hex 8)"
PAYLOAD="{\"id\":\"${EVENT_ID}\",\"object\":\"event\",\"api_version\":\"2024-06-20\",\"created\":${TIMESTAMP},\"livemode\":${LIVEMODE},\"type\":\"ping.webhook_test\",\"data\":{\"object\":{\"id\":\"ping_test\",\"object\":\"ping\"}}}"

SIGNATURE="$(printf '%s' "${TIMESTAMP}.${PAYLOAD}" | openssl dgst -sha256 -hmac "$STRIPE_WEBHOOK_SECRET" -hex | awk '{print $NF}')"
SIG_HEADER="t=${TIMESTAMP},v1=${SIGNATURE}"

echo "Mode     : $MODE"
echo "Env file : $ENV_FILE"
echo "Secret   : ${STRIPE_WEBHOOK_SECRET:0:8}...${STRIPE_WEBHOOK_SECRET: -4}"
echo "Target   : $TARGET_URL"
echo "Event ID : $EVENT_ID"
echo "------------------------------------------------------------"

RESPONSE_FILE="$(mktemp)"
trap 'rm -f "$RESPONSE_FILE"' EXIT

HTTP_CODE="$(curl -sS -o "$RESPONSE_FILE" -w "%{http_code}" \
  -X POST "$TARGET_URL" \
  -H "Content-Type: application/json; charset=utf-8" \
  -H "User-Agent: Stripe/1.0 (+https://stripe.com/docs/webhooks)" \
  -H "Stripe-Signature: ${SIG_HEADER}" \
  --data-binary "$PAYLOAD")"

echo "HTTP Status : $HTTP_CODE"
echo "Response    : $(cat "$RESPONSE_FILE")"

if [[ "$HTTP_CODE" =~ ^2[0-9][0-9]$ ]]; then
  echo "Result      : PASS (Cloudflare + Route + HMAC Signature verified)"
else
  echo "Result      : FAIL (400 = wrong whsec_; 403 = Cloudflare WAF/Bot block; 404 = wrong route)"
  exit 1
fi
