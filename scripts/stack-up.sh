#!/usr/bin/env bash
# Brings up local Supabase for the app and writes .env.local (AD-043, FR-TST-05).
# Safe to run again: a running stack is reused.
#
#   npm run stack:up && npm run dev     # then sign in as owner@alpha.bg / password123
set -euo pipefail

cd "$(dirname "$0")/.."

SUPABASE="npx --yes supabase@2.122.0" # same CLI version as CI
# Not used by the app: the Studio UI, realtime, edge functions, logging, pooler. Storage stays on
# for the agency logo upload (app-polish, AD-078); imgproxy is not needed (no transforms).
EXCLUDED="studio,imgproxy,vector,logflare,supavisor,edge-runtime,realtime,postgres-meta"

# 1. Docker must already be running (Docker Desktop).
if ! docker info >/dev/null 2>&1; then
  echo "stack:up: Docker is not running. Start Docker Desktop and run this again." >&2
  exit 1
fi

# 2. Supabase. The first start pulls images and applies migrations and supabase/seed.sql.
$SUPABASE start -x "$EXCLUDED"

# 3. .env.local, from the running stack. An .env.local that this script did not
# write (for example one pointing at a hosted Supabase project) is kept as .env.local.bak.
MARKER="# Written by scripts/stack-up.sh"
if [ -f .env.local ] && ! head -n 1 .env.local | grep -qF "$MARKER"; then
  mv .env.local .env.local.bak
  echo "stack:up: moved your existing .env.local to .env.local.bak"
fi

STATUS_ENV="$($SUPABASE status -o env)"
env_value() {
  printf '%s\n' "$STATUS_ENV" | sed -n "s/^$1=\"\(.*\)\"$/\1/p"
}

API_URL="$(env_value API_URL)"
ANON_KEY="$(env_value ANON_KEY)"
SERVICE_ROLE_KEY="$(env_value SERVICE_ROLE_KEY)"
if [ -z "$API_URL" ] || [ -z "$ANON_KEY" ] || [ -z "$SERVICE_ROLE_KEY" ]; then
  echo "stack:up: could not read the stack's URL and keys from 'supabase status'." >&2
  exit 1
fi

cat > .env.local <<ENV
$MARKER
NEXT_PUBLIC_SUPABASE_URL=$API_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY
NEXT_PUBLIC_APP_URL=http://localhost:3000
# Email goes to Mailpit (http://localhost:54324); the digest route needs the secret (AD-042).
MAIL_TRANSPORT=smtp
EMAIL_FROM=BrokerCRM <no-reply@brokercrm.local>
CRON_SECRET=local-cron-secret
ENV

echo "stack:up: ready. Run 'npm run dev' and sign in as owner@alpha.bg / password123."
