#!/usr/bin/env bash
set -euo pipefail

API="${STAGING_API_URL:-https://ecm-ai-oauth-staging-api-final.onrender.com}"
DASH="${STAGING_DASHBOARD_URL:-https://ecm-ai-oauth-staging-dashboard.onrender.com}"
HEALTH_DEADLINE_SECONDS="${STAGING_HEALTH_DEADLINE_SECONDS:-360}"
HEALTH_RETRY_INTERVAL_SECONDS="${STAGING_HEALTH_RETRY_INTERVAL_SECONDS:-10}"

response_file="$(mktemp)"
error_file="$(mktemp)"
headers_file="$(mktemp)"
trap 'rm -f "$response_file" "$error_file" "$headers_file"' EXIT

echo "Staging API: $API"
echo "Staging dashboard: $DASH"
echo "Waiting up to ${HEALTH_DEADLINE_SECONDS}s for API readiness (Render Free cold starts are expected)."

deadline=$((SECONDS + HEALTH_DEADLINE_SECONDS))
attempt=0
healthy=false

while (( SECONDS < deadline )); do
  attempt=$((attempt + 1))
  : >"$response_file"
  : >"$error_file"
  : >"$headers_file"
  status="$(curl --connect-timeout 10 --max-time 20 --silent --show-error \
    --dump-header "$headers_file" --output "$response_file" --write-out '%{http_code}' "$API/health" 2>"$error_file" || true)"

  if [[ "$status" =~ ^2[0-9][0-9]$ ]]; then
    if node -e 'const fs=require("node:fs"); const body=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); if(body.status!=="ok") process.exit(1);' "$response_file"; then
      echo "API health ready on attempt $attempt (HTTP $status)."
      cat "$response_file"
      healthy=true
      break
    fi
    echo "Health endpoint returned 2xx but unexpected JSON payload:"
    cat "$response_file"
    exit 1
  fi

  routing_state="$(awk 'tolower($1) == "x-render-routing:" { gsub(/\\r/, "", $2); value=$2 } END { print value }' "$headers_file")"
  if [[ "$status" == "502" && "$routing_state" == "no-deploy" ]]; then
    echo "Render returned HTTP 502 with x-render-routing: no-deploy."
    echo "This is an infrastructure/deployment routing failure, not an application health response."
    echo "Check Render service suspension, free-instance-hour allowance, latest deploy and Git deployment connection."
    echo "Response headers:"
    cat "$headers_file"
    echo "Response body:"
    head -c 2000 "$response_file"
    echo
    exit 1
  fi

  if [[ "$status" != "000" && "$status" != "502" && "$status" != "503" && "$status" != "504" ]]; then
    echo "Health endpoint returned non-retryable HTTP $status."
    cat "$response_file"
    cat "$error_file" >&2
    exit 1
  fi

  echo "Health attempt $attempt not ready (HTTP ${status:-000}); retrying in ${HEALTH_RETRY_INTERVAL_SECONDS}s."
  if [[ "$attempt" == "1" || "$status" == "000" ]]; then
    echo "Response headers:"
    cat "$headers_file"
    echo "Response body:"
    head -c 2000 "$response_file"
    echo
  fi
  if [[ -s "$error_file" ]]; then cat "$error_file" >&2; fi
  sleep "$HEALTH_RETRY_INTERVAL_SECONDS"
done

if [[ "$healthy" != true ]]; then
  echo "API did not become healthy within ${HEALTH_DEADLINE_SECONDS}s."
  echo "Last response headers and body:"
  cat "$headers_file"
  head -c 4000 "$response_file"
  echo
  exit 1
fi

echo "Checking dashboard availability..."
curl --fail --silent --show-error --location --head "$DASH/"

expect_status() {
  local path="$1"
  local expected="$2"
  local actual
  actual="$(curl --connect-timeout 10 --max-time 20 --silent --show-error \
    --output /dev/null --write-out '%{http_code}' "$API$path")"
  if [[ "$actual" != "$expected" ]]; then
    echo "Expected $path to return HTTP $expected, got $actual."
    exit 1
  fi
  echo "$path returned expected HTTP $actual."
}

expect_status "/api/integrations/meta/status" "401"
expect_status "/api/engines/jobs" "401"
expect_status "/api/content/drafts" "401"

echo "Checking credentialed CORS preflight..."
headers="$(curl --connect-timeout 10 --max-time 20 --silent --show-error \
  --dump-header - --output /dev/null --request OPTIONS "$API/api/integrations/meta/start" \
  --header "Origin: $DASH" \
  --header "Access-Control-Request-Method: POST" \
  --header "Access-Control-Request-Headers: authorization,content-type,x-brand-id")"

allow_origin="$(printf '%s\n' "$headers" | awk 'tolower($1) == "access-control-allow-origin:" { sub(/\r$/, "", $2); print $2; exit }')"
allow_credentials="$(printf '%s\n' "$headers" | awk 'tolower($1) == "access-control-allow-credentials:" { sub(/\r$/, "", $2); print $2; exit }')"
if [[ "$allow_origin" != "$DASH" || "${allow_credentials,,}" != "true" ]]; then
  echo "Credentialed CORS preflight failed."
  echo "Expected allow-origin: $DASH and allow-credentials: true."
  echo "$headers"
  exit 1
fi

echo "Staging smoke checks passed."
