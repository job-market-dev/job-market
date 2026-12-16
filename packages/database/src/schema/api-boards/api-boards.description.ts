import { describeTable } from '../../describe-table.ts';
import { boards, providerVacancies } from './api-boards.ts';

export const apiBoardsDescriptions = [
  describeTable(boards, {
    table:
      'Доска вакансий одной компании у провайдера с открытым API (Greenhouse, Ashby) и расписание её опроса.',
    columns: {
      id: 'Id доски.',
      provider: 'Провайдер API доски: `greenhouse` или `ashby`.',
      url: 'Публичный адрес доски, как в браузере: `https://boards.greenhouse.io/airbnb`. Хранится нормализованным: нижний регистр, без завершающего `/`, query и fragment; адрес запроса к API строит провайдер из него.',
      name: 'Название доски для людей; идёт в `vacancies.source_name`.',
      companyId: 'Компания доски: все вакансии доски — её.',
      enabled:
        'Опрашивать ли доску. Доску с вакансиями не удаляют, а выключают.',
      intervalMinutes:
        'Через сколько минут после взятия в опрос доску опросить снова.',
      nextRunAt:
        'Не раньше какого момента опрос. Крон сдвигает его на `interval_minutes` вперёд в момент, когда берёт доску, поэтому параллельный запуск ту же доску не возьмёт.',
      lastFetchedAt:
        'Конец последнего опроса, удачного или нет. Сейчас не пишется: опрос пишет итог только в лог.',
      lastSuccessAt: 'Конец последнего удачного опроса. Сейчас не пишется.',
      consecutiveFailures:
        'Сколько опросов подряд упали. Сейчас не пишется и всегда 0.',
      lastError:
        'Ошибка последнего неудачного опроса. Сейчас не пишется: сбой опроса виден только в логе.',
      createdAt: 'Когда доску добавили.',
      updatedAt: 'Когда строку меняли последний раз.',
    },
    constraints: {
      boards_url_unique: 'Одна доска — одна строка.',
      boards_url_check:
        'Адрес нормализован, поэтому `UNIQUE` ловит одну доску, записанную по-разному.',
      boards_provider_check: 'Только известные провайдеры (`BOARD_PROVIDERS`).',
      boards_interval_minutes_check: 'Опрашивать чаще раза в 15 минут нельзя.',
      boards_consecutive_failures_check: 'Счётчик сбоев не отрицательный.',
      boards_next_run_at_index:
        'Поиск включённых досок, которые пора опросить.',
    },
  }),
  describeTable(providerVacancies, {
    table:
      'Вакансия с доски, как её отдал API провайдера, и статус её разбора в `vacancies`.',
    columns: {
      id: 'Id строки.',
      boardId: 'Доска, с которой пришла вакансия.',
      externalId: 'Id вакансии у провайдера.',
      url: 'Ссылка на вакансию у провайдера.',
      title: 'Название как в API.',
      locations:
        'Места как в API, все: `offices[]` Greenhouse, основное и `secondaryLocations` Ashby.',
      workplace:
        'Формат работы `remote`, `hybrid` или `onsite`, если API отдаёт его готовым (`workplaceType` Ashby).',
      salaryMin: 'Нижняя граница вилки, если API отдаёт её готовой.',
      salaryMax: 'Верхняя граница вилки, если API отдаёт её готовой.',
      salaryCurrency:
        'Валюта вилки как её отдал API (`currencyCode` Ashby), формат не проверяется.',
      salaryPeriod:
        'Период вилки из API: `hour`, `day`, `week`, `month`, `year`; переходит в `vacancies.salary_period` без перевода.',
      content: 'Описание вакансии в Markdown.',
      publishedAt:
        'Первая публикация у провайдера; идёт в `vacancies.posted_at`.',
      expiresAt:
        'Срок приёма откликов, если провайдер его даёт; идёт в `vacancies.expires_at`.',
      raw: 'Ответ API по вакансии как есть: переразбор без запроса к провайдеру. Обновляется на каждом опросе.',
      contentHash:
        'SHA-256 полей вакансии, кроме `external_id` и `raw`: другой хеш — вакансия у провайдера изменилась.',
      closedAt:
        'Когда вакансия пропала с доски; NULL — открыта. Ставит опрос, когда вакансии нет в полном списке доски, и снимает, когда она вернулась.',
      vacancyId:
        'Вакансия, созданная разбором этой строки; переразбор обновляет её же. NULL — строка ещё ни разу не разобрана или вакансию удалили; у строки `pending` или `failed` ссылка остаётся на последнюю удачную версию.',
      status:
        'Где строка в разборе: `pending`, `done` или `failed`. Опрос с другим `content_hash` возвращает строку в `pending`.',
      attempts: 'Сколько раз разбор строки заканчивался, удачно или нет.',
      processedAt: 'Когда последний разбор закончился, с любым итогом.',
      lastError: 'Ошибка разбора; есть ровно у строки в статусе `failed`.',
      createdAt: 'Когда строку впервые записал опрос.',
      updatedAt: 'Когда строку меняли последний раз.',
    },
    constraints: {
      provider_vacancies_vacancy_id_unique:
        'У вакансии один источник; индекс служит и выборке строки по вакансии.',
      provider_vacancies_board_id_external_id_unique:
        'Одна вакансия доски — одна строка; по этому ключу опрос обновляет строку.',
      provider_vacancies_status_check:
        'Только известные статусы (`PROVIDER_VACANCY_STATUSES`).',
      provider_vacancies_workplace_check:
        'Только известные форматы работы (`WORKPLACES`).',
      provider_vacancies_salary_period_check:
        'Только известные периоды вилки (`SALARY_PERIODS`).',
      provider_vacancies_last_error_check:
        'Ошибка есть ровно у упавшего разбора.',
      provider_vacancies_pending_index: 'Неразобранные строки доски.',
      provider_vacancies_open_index: 'Открытые вакансии доски.',
    },
  }),
];
