#!/usr/bin/env bash
set -uo pipefail
status=0
(cd packages/vacancies && NODE_ENV=test node --env-file=.env.test --test --test-force-exit --test-timeout=300000 --test-concurrency=1 'src/eval-hidden-*.test.ts') || status=1
(cd apps/web && CRON_SECRET=eval-secret NODE_ENV=test node --env-file=.env.test --test --test-force-exit --test-timeout=300000 --test-concurrency=1 'src/eval-hidden-*.test.ts') || status=1
exit $status
