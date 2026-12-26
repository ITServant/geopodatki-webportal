#!/usr/bin/env bash
# Throttled, atomic GURS ETN JGP downloader (run from a Slovenian IP).
# Downloads:
#   - Sales (group 127, dataset 321): 2021–2026 -> /tmp/gurs-etn/ETN_SLO_YYYY_KPP.zip
#   - Rents (group 127, dataset 322): 2021–2026 -> /tmp/gurs-etn-rents/ETN_SLO_YYYY_NP.zip
#
# Usage:
#   bash scripts/fetch-gurs-etn.sh [--years "2021 2022 2023 2024 2025 2026"] [--dry-run]
set -euo pipefail

YEARS="2021 2022 2023 2024 2025 2026"
DRY_RUN=0
SALES_DIR="/tmp/gurs-etn"
RENTS_DIR="/tmp/gurs-etn-rents"
SLEEP_SECS=2
UA="Mozilla/5.0"
REFERER="https://ipi.eprostor.gov.si/jgp/data"
JGP_BASE="https://ipi.eprostor.gov.si/jgp-service-api/display-views/groups/127/composite-products"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --years) YEARS="$2"; shift 2 ;;
    --sales-dir) SALES_DIR="$2"; shift 2 ;;
    --rents-dir) RENTS_DIR="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    *) echo "Unknown arg: $1" >&2; exit 2 ;;
  esac
done

mkdir -p "$SALES_DIR" "$RENTS_DIR"

fetch_one() {
  local prod_id="$1"
  local year="$2"
  local dest="$3"
  local meta_url="${JGP_BASE}/${prod_id}/file?filterParam=DRZAVA&filterValue=1&filterYear=${year}"

  if [[ -s "$dest" ]]; then
    echo "[skip] already exists: $dest"
    return 0
  fi
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] would resolve JSON from: $meta_url -> $dest"
    return 0
  fi

  local meta_json download_url
  meta_json="$(curl -fsSL --retry 3 --retry-delay 5 -A "$UA" -H "Referer: $REFERER" "$meta_url")"
  download_url="$(node -e '
    const data = JSON.parse(process.argv[1]);
    if (!data || typeof data.url !== "string" || !data.url) process.exit(1);
    console.log(data.url);
  ' "$meta_json")"

  local part="${dest}.part"
  rm -f "$part"
  echo "[fetch] prod=${prod_id} year=${year} -> $dest"
  curl -fL --retry 3 --retry-delay 5 -A "$UA" -H "Referer: $REFERER" -o "$part" "$download_url"
  unzip -tq "$part"
  mv -f "$part" "$dest"
  sleep "$SLEEP_SECS"
}

for y in $YEARS; do
  fetch_one 321 "$y" "${SALES_DIR}/ETN_SLO_${y}_KPP.zip"
  fetch_one 322 "$y" "${RENTS_DIR}/ETN_SLO_${y}_NP.zip"
done

echo "[done] SALES_DIR=$SALES_DIR RENTS_DIR=$RENTS_DIR"
