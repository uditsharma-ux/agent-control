#!/usr/bin/env bash
# Runs the built app in Supabase mode against real PostgreSQL + PostgREST, with a stand-in sign-in service.
# Usage (after `npm run build`): POSTGREST=/path/to/postgrest scripts/test-supabase-mode.sh
set -euo pipefail
cd "$(dirname "$0")/.."
exec scripts/test-postgres.sh bash scripts/supabase-mode-inner.sh
