#!/usr/bin/env bash
set -uo pipefail
cp "$EVAL_TASK_DIR/../_shared/eval-hidden-harness.ts.eval" apps/web/src/eval-hidden-harness.ts
cd apps/web
CRON_SECRET=eval-secret AI_GATEWAY_API_KEY=eval-key NODE_ENV=test node --env-file=.env.test --test --test-force-exit --test-timeout=300000 --test-concurrency=1 'src/eval-hidden-*.test.ts'
status=$?
rm -f src/eval-hidden-harness.ts
exit $status
