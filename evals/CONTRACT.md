# Контракт модулей evals (временный файл для параллельной работы, удалить перед PR)

## Задача: evals/tasks/<номер PR>/
- task.toml: id, issue, title, base_sha (первый родитель коммита мержа), reference_sha (коммит мержа), timeout_minutes (45), hidden_tests (пути в репозитории), p2p (пишет validate; нет — задача не проверена).
- instruction.md — текст issue (+ «Интерфейс» при необходимости), ссылки github.com/<owner>/job-market/blob/<sha>/<path> → <path>.
- tests/files/<пути репозитория> — скрытые тесты; tests/test.sh — запускает их (cwd = рабочая копия, env EVAL_TASK_DIR, EVAL_DATABASE_URL).
- src/task.ts: loadTask(id): Task { id, issue, title, baseSha, referenceSha, timeoutMinutes, hiddenTests, p2p: string[] | null, instruction, dir }; taskIds().
- src/run-tests.ts: resetDatabase, runHiddenTests({task, workdir, exec, databaseUrl}) → {summary: TestSummary, log}, runP2P({task, workdir, exec, databaseUrl, baseRef}) → {summary, log}. P2P: файлы p2p восстанавливаются из baseRef рабочей копии, затем `pnpm test --continue` целиком.

## Прогон: refs/evals/<run_id>/<task>/<config>/<repeat>
- коммит A (дерево агента + .eval/) → родитель C (base + слой конфига) → родитель base_sha.
- .eval/result.json (TrialResult из src/types.ts), .eval/transcript.jsonl, .eval/tests.log, .eval/checks.log, .eval/judge/<J1..J5|L>.json, .eval/prompt.md.
- «против base» = C..A без .eval/; «против эталона» = дерево A против reference_sha по файлам, изменённым в C..A ∪ base..reference.
