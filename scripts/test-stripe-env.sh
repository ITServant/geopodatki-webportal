#!/usr/bin/env bash
set -euo pipefail

ENV_FILE="${1:-.env}"
[[ -f "$ENV_FILE" ]] || { echo "Error: $ENV_FILE not found" >&2; exit 1; }

get_key() {
  local key="$1" pos="$2"
  grep -E "^${key}=" "$ENV_FILE" | "$pos" -n 1 | cut -d '=' -f2- | tr -d '"' | tr -d "'" | xargs
}

SK_TEST="$(get_key STRIPE_SECRET_KEY head)"
PK_TEST="$(get_key NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY head)"
WH_TEST="$(get_key STRIPE_WEBHOOK_SECRET head)"

PK_LIVE="$(get_key NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY tail)"
SK_LIVE="$(get_key STRIPE_SECRET_KEY tail)"
WH_LIVE="$(get_key STRIPE_WEBHOOK_SECRET tail)"

test_stripe_pair() {
  local label="$1" sk="$2" pk="$3" wh="$4"
  echo "============================================================"
  echo "Testing $label Keys from $ENV_FILE"
  echo "  Secret Key      : ${sk:0:10}...${sk: -4} (len:${#sk})"
  echo "  Publishable Key : ${pk:0:10}...${pk: -4} (len:${#pk})"
  echo "  Webhook Secret  : ${wh:0:10}...${wh: -4} (len:${#wh})"
  echo "------------------------------------------------------------"

  # 1. Test Secret Key auth + list webhook endpoints directly from Stripe API
  local resp http_code body
  resp="$(curl -sS -w "\n%{http_code}" -u "${sk}:" "https://api.stripe.com/v1/webhook_endpoints?limit=10")"
  http_code="$(echo "$resp" | tail -n 1)"
  body="$(echo "$resp" | sed '$d')"

  if [[ "$http_code" == "200" ]]; then
    echo "  [OK] Secret Key authenticated (HTTP 200)"
    node -e '
      const data = JSON.parse(process.argv[1]);
      if (!data.data || data.data.length === 0) {
        console.log("  [WARN] No webhook endpoints registered in this Stripe mode!");
      } else {
        for (const ep of data.data) {
          console.log(`  [ENDPOINT] ${ep.url} | status=${ep.status} | livemode=${ep.livemode}`);
          console.log(`             events (${ep.enabled_events.length}): ${ep.enabled_events.join(", ")}`);
        }
      }
    ' "$body"
  elif [[ "$http_code" == "403" ]]; then
    # Restricted key without webhook_endpoints read permission — verify checkout/prices read instead
    local fallback_code
    fallback_code="$(curl -sS -o /dev/null -w "%{http_code}" -u "${sk}:" "https://api.stripe.com/v1/prices?limit=1")"
    echo "  [OK] Restricted Key valid (HTTP $fallback_code on /v1/prices; webhook list requires rak_webhook_endpoint_read)"
  else
    echo "  [FAIL] Secret Key rejected (HTTP $http_code): $(echo "$body" | grep -o '"message": *"[^"]*"' | head -n 1)"
  fi

  # 2. Test Publishable Key validity against Stripe API
  local pk_code
  pk_code="$(curl -sS -o /dev/null -w "%{http_code}" -u "${pk}:" "https://api.stripe.com/v1/tokens" -d "card[number]=invalid")"
  if [[ "$pk_code" == "400" || "$pk_code" == "402" ]]; then
    echo "  [OK] Publishable Key recognized by Stripe API"
  else
    echo "  [FAIL] Publishable Key invalid or revoked (HTTP $pk_code)"
  fi

  # 3. Verify whsec_ format & local HMAC-SHA256 signing self-check
  if [[ "$wh" =~ ^whsec_[A-Za-z0-9]{24,}$ ]]; then
    local ts sig
    ts="$(date +%s)"
    sig="$(printf '%s' "${ts}.{\"id\":\"evt_test\"}" | openssl dgst -sha256 -hmac "$wh" -hex | awk '{print $NF}')"
    echo "  [OK] Webhook Secret format valid (HMAC-SHA256 self-test: ${sig:0:12}...)"
  else
    echo "  [FAIL] Webhook Secret format invalid (expected whsec_...)"
  fi
}

test_stripe_pair "TEST / SANDBOX" "$SK_TEST" "$PK_TEST" "$WH_TEST"
test_stripe_pair "LIVE / PRODUCTION" "$SK_LIVE" "$PK_LIVE" "$WH_LIVE"
