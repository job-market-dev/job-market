#!/usr/bin/env bash
set -uo pipefail
cd packages/api-boards
NODE_ENV=test node --env-file=.env.test --test --test-force-exit --test-timeout=300000 --test-concurrency=1 'src/eval-hidden-*.test.ts'
