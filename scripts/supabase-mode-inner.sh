#!/usr/bin/env bash
set -euo pipefail
export JWT_SECRET=local-test-secret-that-is-at-least-32-characters
export REST_PORT=5434 PORT=5435
export TEST_USERS='{"meera@example.test":"aaaaaaaa-0000-0000-0000-000000000001","arjun@example.test":"aaaaaaaa-0000-0000-0000-000000000002","sana@example.test":"aaaaaaaa-0000-0000-0000-000000000003","dev@example.test":"aaaaaaaa-0000-0000-0000-000000000004","stranger@example.test":"aaaaaaaa-0000-0000-0000-000000000009"}'
jwt() { node -e 'const c=require("crypto"),b=o=>Buffer.from(JSON.stringify(o)).toString("base64url"),d=b({alg:"HS256",typ:"JWT"})+"."+b({role:process.argv[1],exp:4102444800});console.log(d+"."+c.createHmac("sha256",process.env.JWT_SECRET).update(d).digest("base64url"))' "$1"; }
PGRST_DB_URI=${PG_URL/postgres@/authenticator:test@} PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET=$JWT_SECRET PGRST_SERVER_PORT=$REST_PORT \
  "${POSTGREST:-postgrest}" >/tmp/postgrest.log 2>&1 & P1=$!
node scripts/fake-supabase.mjs >/tmp/harness.log 2>&1 & P2=$!
export AUTH_MODE=supabase SUPABASE_URL=http://127.0.0.1:$PORT SUPABASE_ANON_KEY=$(jwt anon) SUPABASE_SERVICE_ROLE_KEY=$(jwt service_role) APP_URL=http://127.0.0.1:3112
sleep 2
npx tsx scripts/seed.ts
for pair in meera:1 arjun:2 sana:3 dev:4; do
  psql "$PG_URL" -qc "update actors set auth_id='aaaaaaaa-0000-0000-0000-00000000000${pair#*:}' where id='${pair%:*}'"
done
! curl -s -o /dev/null $APP_URL || { echo "Port 3112 is already in use." >&2; exit 1; }
node node_modules/next/dist/bin/next start -p 3112 >/tmp/app.log 2>&1 & P3=$!
trap 'kill $P1 $P2 $P3 2>/dev/null || true' EXIT
for i in $(seq 1 40); do curl -sf -o /dev/null $APP_URL/login && break; sleep 0.5; done
npx playwright test -c playwright.supabase.config.ts
