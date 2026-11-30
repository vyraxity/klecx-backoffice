#!/usr/bin/env bash
# Every check CI runs, in the same order. Needs APP_ENV and APP_URL in the
# environment or in .env.local (e.g. APP_ENV=local APP_URL=http://localhost:3200).
# From Step 1.2 on it also applies the migrations (needs DATABASE_URL).
set -euo pipefail

step() { printf '\n▶ %s\n' "$*"; }

if [ -f prisma/schema.prisma ]; then
  step "prisma validate";   npx prisma validate
  step "prisma migrate deploy"; npx prisma migrate deploy
  step "schema matches migrations"
  npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
fi
step "lint";        npm run lint
step "typecheck";   npm run typecheck
step "test";        npm test -- --ci
step "build";       npm run build
step "audit";       npm run check:audit

printf '\n✅ verify passed\n'
