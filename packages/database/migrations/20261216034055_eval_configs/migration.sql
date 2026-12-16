CREATE TABLE "eval_configs" (
	"name" text PRIMARY KEY,
	"description" text NOT NULL,
	"model" text NOT NULL,
	"effort" text,
	"agents_md_root" text NOT NULL,
	"agents_md_packages" text NOT NULL,
	"skills" text NOT NULL,
	"allowed_tools" text[] NOT NULL,
	"prompt" text NOT NULL,
	"based_on" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "eval_configs_name_check" CHECK ("name" ~ '^[a-z0-9][a-z0-9-]*$'),
	CONSTRAINT "eval_configs_sources_check" CHECK ("agents_md_root" IN ('main', 'base', 'none') AND "agents_md_packages" IN ('main', 'base', 'none') AND "skills" IN ('main', 'base', 'none')),
	CONSTRAINT "eval_configs_prompt_check" CHECK ("prompt" LIKE '%{{issue}}%' AND "prompt" LIKE '%{{instruction}}%'),
	CONSTRAINT "eval_configs_allowed_tools_check" CHECK (cardinality("allowed_tools") > 0)
);
--> statement-breakpoint
ALTER TABLE "eval_configs" ADD CONSTRAINT "eval_configs_based_on_fkey" FOREIGN KEY ("based_on") REFERENCES "eval_configs"("name") ON DELETE RESTRICT;
--> statement-breakpoint
INSERT INTO "eval_configs" ("name", "description", "model", "effort", "agents_md_root", "agents_md_packages", "skills", "allowed_tools", "prompt", "based_on") VALUES
  ('current', 'Текущая настройка агента доски', 'opus', NULL, 'main', 'base', 'main', ARRAY['Read', 'Write', 'Edit', 'MultiEdit', 'Glob', 'Grep', 'WebFetch', 'Bash(git:*)', 'Bash(gh:*)', 'Bash(pnpm:*)', 'Bash(node:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(find:*)', 'Bash(head:*)', 'Bash(tail:*)', 'Bash(wc:*)', 'Bash(jq:*)', 'Bash(mkdir:*)', 'Bash(mv:*)', 'Bash(cp:*)', 'Bash(rm:*)'], $prompt$Ты агент-разработчик в этом репозитории. Человек утвердил задачу (issue) ниже, твоя работа — сделать по ней изменения, готовые к ревью. Пиши по-русски.

1. Текст задачи — ниже, в теге `<issue>`. Разделы «Задача», «Источник», «Критерии готовности», «Вне задачи» — это твоё задание. Ссылки из «Источника» на файлы репозитория уже заменены на пути в рабочей копии.
2. Прочитай корневой AGENTS.md и AGENTS.md пакетов, которые будешь менять, если они есть. Это обязательные правила, по ним тебя будет ревьюить другой Claude. Каких-то файлов, на которые ссылаются задача или документация (например, AGENTS.md или skills), в рабочей копии может не быть — так задумано: работай без них, а пункт задачи про отсутствующий файл пропусти.
3. Если по задаче нельзя понять, что сделать, или она требует решения человека, ничего не меняй и верни status "blocked" с причиной. Частный вопрос, на который задача не отвечает, и расхождение задачи с AGENTS.md решай по разделу «Задача» корневого AGENTS.md, если он есть.
4. Прогони проверки из раздела «Перед коммитом» AGENTS.md: `pnpm check`, `pnpm test` (тестовая база уже поднята, перед тестами `pnpm db:migrate:test`), при правке схемы БД `pnpm db:generate`. Исправь то, что сломал.

Сделай задачу целиком, не больше неё, и закоммить в текущую ветку. Ветку не создавай, PR не открывай: удалённого репозитория нет.

В ответе: status "done" и в reason 2–5 предложений, что сделано, либо status "blocked" и причина в reason.

<issue number="{{issue}}">
{{instruction}}
</issue>
$prompt$, NULL),
  ('no-agents-md', 'Без AGENTS.md, skills из main', 'opus', NULL, 'none', 'none', 'main', ARRAY['Read', 'Write', 'Edit', 'MultiEdit', 'Glob', 'Grep', 'WebFetch', 'Bash(git:*)', 'Bash(gh:*)', 'Bash(pnpm:*)', 'Bash(node:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(find:*)', 'Bash(head:*)', 'Bash(tail:*)', 'Bash(wc:*)', 'Bash(jq:*)', 'Bash(mkdir:*)', 'Bash(mv:*)', 'Bash(cp:*)', 'Bash(rm:*)'], $prompt$Ты агент-разработчик в этом репозитории. Человек утвердил задачу (issue) ниже, твоя работа — сделать по ней изменения, готовые к ревью. Пиши по-русски.

1. Текст задачи — ниже, в теге `<issue>`. Разделы «Задача», «Источник», «Критерии готовности», «Вне задачи» — это твоё задание. Ссылки из «Источника» на файлы репозитория уже заменены на пути в рабочей копии.
2. Прочитай корневой AGENTS.md и AGENTS.md пакетов, которые будешь менять, если они есть. Это обязательные правила, по ним тебя будет ревьюить другой Claude. Каких-то файлов, на которые ссылаются задача или документация (например, AGENTS.md или skills), в рабочей копии может не быть — так задумано: работай без них, а пункт задачи про отсутствующий файл пропусти.
3. Если по задаче нельзя понять, что сделать, или она требует решения человека, ничего не меняй и верни status "blocked" с причиной. Частный вопрос, на который задача не отвечает, и расхождение задачи с AGENTS.md решай по разделу «Задача» корневого AGENTS.md, если он есть.
4. Прогони проверки из раздела «Перед коммитом» AGENTS.md: `pnpm check`, `pnpm test` (тестовая база уже поднята, перед тестами `pnpm db:migrate:test`), при правке схемы БД `pnpm db:generate`. Исправь то, что сломал.

Сделай задачу целиком, не больше неё, и закоммить в текущую ветку. Ветку не создавай, PR не открывай: удалённого репозитория нет.

В ответе: status "done" и в reason 2–5 предложений, что сделано, либо status "blocked" и причина в reason.

<issue number="{{issue}}">
{{instruction}}
</issue>
$prompt$, 'current'),
  ('bare', 'Без AGENTS.md и без skills', 'opus', NULL, 'none', 'none', 'none', ARRAY['Read', 'Write', 'Edit', 'MultiEdit', 'Glob', 'Grep', 'WebFetch', 'Bash(git:*)', 'Bash(gh:*)', 'Bash(pnpm:*)', 'Bash(node:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(find:*)', 'Bash(head:*)', 'Bash(tail:*)', 'Bash(wc:*)', 'Bash(jq:*)', 'Bash(mkdir:*)', 'Bash(mv:*)', 'Bash(cp:*)', 'Bash(rm:*)'], $prompt$Ты агент-разработчик в этом репозитории. Человек утвердил задачу (issue) ниже, твоя работа — сделать по ней изменения, готовые к ревью. Пиши по-русски.

1. Текст задачи — ниже, в теге `<issue>`. Разделы «Задача», «Источник», «Критерии готовности», «Вне задачи» — это твоё задание. Ссылки из «Источника» на файлы репозитория уже заменены на пути в рабочей копии.
2. Прочитай корневой AGENTS.md и AGENTS.md пакетов, которые будешь менять, если они есть. Это обязательные правила, по ним тебя будет ревьюить другой Claude. Каких-то файлов, на которые ссылаются задача или документация (например, AGENTS.md или skills), в рабочей копии может не быть — так задумано: работай без них, а пункт задачи про отсутствующий файл пропусти.
3. Если по задаче нельзя понять, что сделать, или она требует решения человека, ничего не меняй и верни status "blocked" с причиной. Частный вопрос, на который задача не отвечает, и расхождение задачи с AGENTS.md решай по разделу «Задача» корневого AGENTS.md, если он есть.
4. Прогони проверки из раздела «Перед коммитом» AGENTS.md: `pnpm check`, `pnpm test` (тестовая база уже поднята, перед тестами `pnpm db:migrate:test`), при правке схемы БД `pnpm db:generate`. Исправь то, что сломал.

Сделай задачу целиком, не больше неё, и закоммить в текущую ветку. Ветку не создавай, PR не открывай: удалённого репозитория нет.

В ответе: status "done" и в reason 2–5 предложений, что сделано, либо status "blocked" и причина в reason.

<issue number="{{issue}}">
{{instruction}}
</issue>
$prompt$, 'current');
