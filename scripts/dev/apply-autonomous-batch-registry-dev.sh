#!/usr/bin/env bash
set -euo pipefail
# Explicit DEV-only one-shot migration. Never accepts PROD connection variable.
[[ "${APP_ENV:-}" == 'development' ]] || { echo 'DEV_ENV_REQUIRED'; exit 1; }
[[ "${BATCH_REGISTRY_DEV_APPLY:-}" == 'YES' ]] || { echo 'EXPLICIT_DEV_APPLY_REQUIRED'; exit 1; }
[[ -n "${SUPABASE_DATABASE_URL_DEV:-}" ]] || { echo 'DEV_DATABASE_URL_REQUIRED'; exit 1; }
[[ -z "${SUPABASE_DATABASE_URL:-}" ]] || { echo 'PROD_DATABASE_VARIABLE_PRESENT_BLOCKED'; exit 1; }
command -v psql >/dev/null || { echo 'PSQL_REQUIRED'; exit 1; }
root="$(cd "$(dirname "$0")/../.." && pwd)"
psql "$SUPABASE_DATABASE_URL_DEV" -X -v ON_ERROR_STOP=1 -1 -f "$root/artifacts/api-server/migrations/20261129_dev_autonomous_batches.sql"
echo 'BATCH_REGISTRY_DEV_MIGRATION_APPLIED'
