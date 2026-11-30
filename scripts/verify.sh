#!/usr/bin/env bash
# Every check CI runs, in the same order. Needs APP_ENV, APP_URL,
# BETTER_AUTH_SECRET and DATABASE_URL exported in the shell. DATABASE_URL must
# be a throwaway database whose name contains _test, _ci or _e2e (e.g.
# klecx_backoffice_test): the tests empty its tables and refuse any other name.
set -euo pipefail

step() { printf '\n▶ %s\n' "$*"; }

step "prisma validate";        npx prisma validate
step "prisma migrate deploy";  npx prisma migrate deploy
step "schema matches migrations"
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
step "lint";        npm run lint
step "typecheck";   npm run typecheck
step "test";        npm test -- --ci
step "build";       npm run build
step "audit";       npm run check:audit

printf '\n✅ verify passed\n'
