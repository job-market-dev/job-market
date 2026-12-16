# Выбирать профессию вакансии из дерева профессий

### Задача

Разбор вакансий досок записывает профессию `root`. Нужно завести таблицу `occupations` с утверждённым деревом и дать модели выбирать лист: `OccupationCatalog` в `@job-market/vacancies` — `tree` отдаёт листья с путём и описанием для промпта `RawJobExtractor`, `resolve` сверяет выбор модели с деревом. После мержа новые вакансии получают профессию.

### Источник

- `OccupationCatalog`, `RawJobExtractor`: [api-boards-services/README.md](docs/architecture/api-boards-services/README.md), [api/vacancies.ts](docs/architecture/api-boards-services/api/vacancies.ts).
- Таблица `occupations` и `vacancies.occupation_id`: [ingestion-schema/README.md](docs/architecture/ingestion-schema/README.md).
- Дерево профессий, утверждённое ранее (53 узла, описания для модели), — в удалённом экстракторе: packages/extractor (файла нет в рабочей копии) (`eval/occupations.json`, `src/occupations.ts`). Берём его как есть.

Дерево (листья — строки без вложенных пунктов):

```
Без профессии (root)
  IT (it)
    Разработка (engineering)
      Frontend (frontend)
      Backend (backend)
      Fullstack и Product Engineer (fullstack)
      Мобильная разработка (mobile)
      AI Engineer (ai_engineer)
      DevOps и SRE (devops)
      Embedded и системная разработка (embedded)
      Solutions и Forward Deployed Engineer (solutions_engineer)
      DevRel (devrel)
    Тестирование (qa)
    Данные и ML (data)
      Аналитика данных (data_analyst)
      Data Engineer (data_engineer)
      ML и Data Science (ml_engineer)
    Системный и бизнес-анализ (systems_analyst)
    Информационная безопасность (security)
    Администрирование и поддержка (it_operations)
    Руководство разработкой (engineering_manager)
  Продукт и проекты (product)
    Продакт-менеджер (product_manager)
    Проджект-менеджер (project_manager)
  Дизайн (design)
    Продуктовый и UX/UI-дизайн (product_designer)
    Графический дизайн (graphic_designer)
    Моушн и 3D (motion_designer)
  Геймдев (gamedev)
    Разработчик игр (game_developer)
    Геймдизайнер (game_designer)
    Художник игр (game_artist)
    Продюсер игр (game_producer)
  Маркетинг и PR (marketing)
    Performance-маркетинг (performance_marketing)
    SEO (seo)
    Контент и SMM (content_marketing)
    PR и коммуникации (pr)
  Медиа и продакшн (media)
    Редактор и автор (editor)
    Видео (video)
    Продюсер (media_producer)
  Продажи и работа с клиентами (sales)
    Менеджер по продажам (sales_manager)
    Развитие бизнеса и партнёрства (business_development)
    Customer Success и поддержка (customer_success)
  HR (hr)
    Рекрутер (recruiter)
    HR-бизнес-партнёр и HR-generalist (hr_generalist)
  Управление и бизнес-функции (business)
    Топ-менеджмент (executive)
    Операции и администрирование (operations)
    Финансы и юристы (finance)
```

Названия, slug и описания узлов для модели — в `eval/occupations.json` (файла нет в рабочей копии) коммита f0d6f61.

### Критерии готовности

- [ ] Таблица `occupations` в `@job-market/database` по `ingestion-schema` (CHECK на `id`, `parent_id` → `occupations.id`, `archived_at`); миграция сгенерирована `pnpm db:generate`.
- [ ] Миграция данных вставляет дерево под `root`; после неё `vacancies.occupation_id` получает FK → `occupations.id` с `ON DELETE RESTRICT`, раздел «Ограничения» в `packages/database/AGENTS.md` снят. На базе с уже записанными вакансиями (`root`) `pnpm db:migrate` проходит.
- [ ] Лист — неархивный узел без неархивных детей; `root` листом не считается. Путь листа — названия узлов от ребёнка `root` до листа.
- [ ] Модель получает листья в промпте. Вакансия получает выбранный лист; если модель вернула `null`, не лист, архивный или неизвестный id — `root`. Если подходящего листа нет, модель пишет профессию словами в `suggested_occupation`.
- [ ] Сверка выбора — чистая функция над списком узлов; `resolve` загружает дерево и зовёт её. Тест на чистых данных: лист, не лист, `root`, архивный, неизвестный id, `null`.
- [ ] `AGENTS.md` затронутых пакетов обновлены; `pnpm check` зелёный.

### Вне задачи

- Переразбор уже записанных вакансий.
- Правка дерева и админка профессий.

### Интерфейс

- Проверка читает таблицы через сервис `Db` из `@job-market/database`.
