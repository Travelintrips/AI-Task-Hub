#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
name="b00106-r11-fixture-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
docker run --rm -d --network none --name "$name" -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=b00106_r11_generation3_qa postgres:17-alpine >/dev/null
for i in $(seq 1 40); do
 if docker exec "$name" pg_isready -U postgres -d b00106_r11_generation3_qa >/dev/null 2>&1; then break; fi
 sleep 1
done
docker exec -i -e PGOPTIONS="-c cst.test_r11_generation3=DISPOSABLE_ONLY" "$name" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_r11_generation3_qa < b00106-r11-disposition-pg17.fixture.sql
