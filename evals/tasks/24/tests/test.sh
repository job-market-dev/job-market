#!/usr/bin/env bash
set -uo pipefail
cd packages/geo
NODE_ENV=test node --env-file=.env.test --test --test-force-exit --test-timeout=600000 --test-concurrency=1 'scripts/eval-hidden-*.test.ts'
