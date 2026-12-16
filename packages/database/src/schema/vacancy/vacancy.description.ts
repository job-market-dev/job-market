import { describeTable } from '../../describe-table.ts';
import { vacancyLocations } from './vacancy-location.ts';
import { vacancySkills } from './vacancy-skill.ts';
import { vacancies } from './vacancy.ts';

export const vacancyDescriptions = [
  describeTable(vacancies, {
    table:
      'Вакансия, извлечённая из строки источника. Ссылку держит строка источника (`api_boards.provider_vacancies.vacancy_id`), а вакансия знает только вид источника; ссылка, дата и название источника скопированы сюда, чтобы лента и поиск читали одну таблицу. Статус не хранится: открыта — `closed_at IS NULL AND (expires_at IS NULL OR expires_at > now())`.',
    columns: {
      id: 'Id вакансии.',
      source:
        'Вид источника: `api` — строка `api_boards.provider_vacancies` с этим `vacancy_id`.',
      sourceUrl: 'Ссылка на вакансию в источнике.',
      sourceName: 'Название источника: для доски — `api_boards.boards.name`.',
      postedAt: 'Первая публикация в источнике.',
      expiresAt: 'Срок приёма откликов из источника.',
      closedAt:
        'Когда вакансия закрылась; NULL — не закрыта. Сейчас пишет только опрос досок: пропавшую с доски закрывает с причиной `gone`, вернувшуюся открывает.',
      closedReason:
        'Почему закрылась: `gone` — пропала из источника, `source_closed` — источник отдал её закрытой, `expired` — прошёл `expires_at`, `manual` — закрыли руками.',
      language: 'Язык текста вакансии, ISO 639-1; определяет модель.',
      requisitionId:
        'Id заявки на найм у работодателя, если источник его отдаёт. Сейчас не пишется.',
      fingerprint:
        'SHA-256 нормализованных компании и названия: поиск кандидатов в дубли.',
      duplicateOfId:
        'Оригинал, если вакансия — дубль той же вакансии из другого источника. Дубль ссылается прямо на оригинал, цепочек нет. Сейчас не пишется: дубли не ищутся.',
      title: 'Название роли.',
      occupationId:
        'Профессия: лист дерева `occupations`; `root`, если модель не выбрала подходящий лист.',
      suggestedOccupation:
        'Профессия словами модели, если подходящего листа в дереве нет.',
      seniorities:
        'Грейды роли (`SENIORITIES`): «Middle/Senior» — два значения, стажировка — `intern`.',
      experienceYearsMin: 'Нижняя граница лет опыта.',
      company:
        'Компания словами текста; у вакансии с доски — название компании доски.',
      companyUrl: 'Сайт компании, если он есть в тексте.',
      companyId:
        'Компания из справочника; у вакансии с доски — компания доски.',
      hiringParty:
        'Кто нанимает: `employer` — сама компания, `agency` — агентство или рекрутёр, `unknown` — не понять.',
      workplace:
        'Формат работы `remote`, `hybrid` или `onsite`; из API, если он его отдаёт, иначе из текста.',
      isRemoteFromAnywhere:
        'Можно работать из любой страны: среди мест есть «откуда угодно».',
      locations:
        'Места словами текста по порядку, включая «откуда угодно»: копия для показа.',
      workHours: 'Объём работы: `full_time`, `part_time`.',
      contractTypes:
        'Форма найма: `employee` — штат, `contractor` — контракт или B2B, `freelance` — проект, `temporary` — срочный найм.',
      salaryMin: 'Нижняя граница базовой вилки, как в источнике.',
      salaryMax: 'Верхняя граница базовой вилки, как в источнике.',
      salaryCurrency:
        'Валюта вилки: из текста — код ISO 4217 заглавными, от провайдера — как в `api_boards.provider_vacancies.salary_currency`, без проверки.',
      salaryPeriod: 'Период вилки: `hour`, `day`, `week`, `month`, `year`.',
      salaryGross: '`true` — до налогов, `false` — на руки; NULL — не сказано.',
      salarySource:
        'Откуда вилка: `provider` — из полей API, `text` — из описания.',
      salaryMonthMinUsd:
        'Нижняя граница в USD за месяц для фильтра и сортировки: период × коэффициент × курс из `currency_rates`. NULL, если нет периода или курса.',
      salaryMonthMaxUsd:
        'Верхняя граница в USD за месяц, считается как `salary_month_min_usd`.',
      salaryRaw: 'Зарплата дословно, как в тексте.',
      equity: 'Предлагают долю или опционы; NULL — не сказано.',
      languages:
        'Языки, которые требуют от кандидата: `[{code, level}]`, `code` — ISO 639-1, `level` — CEFR или `native`.',
      relocation: 'Помогают с переездом; NULL — не сказано.',
      visaSponsorship: 'Спонсируют визу; NULL — не сказано.',
      apply: 'Как откликнуться: `{urls, emails, directMessage}`.',
      summary:
        'Одно-два предложения на русском: чем занимается команда и что делать на роли.',
      responsibilities: 'Обязанности пунктами, на языке вакансии.',
      requirements: 'Требования пунктами, на языке вакансии.',
      benefits: 'Условия и бонусы пунктами, на языке вакансии.',
      searchVector:
        'Полнотекстовый поиск по словарям `russian` и `english`: вес A — название, B — компания и навыки, C — `summary`, обязанности, требования и условия, D — описание из строки источника. Строит код при записи.',
      createdAt: 'Когда вакансию извлекли.',
      updatedAt: 'Когда строку меняли последний раз.',
    },
    constraints: {
      vacancies_source_check:
        'Только известные виды источников (`VACANCY_SOURCES`).',
      vacancies_closed_reason_presence_check:
        'Причина закрытия есть ровно у закрытой вакансии.',
      vacancies_closed_reason_check:
        'Только известные причины закрытия (`VACANCY_CLOSED_REASONS`).',
      vacancies_seniorities_check: 'Только известные грейды (`SENIORITIES`).',
      vacancies_hiring_party_check:
        'Только известные стороны найма (`HIRING_PARTIES`).',
      vacancies_workplace_check:
        'Только известные форматы работы (`WORKPLACES`).',
      vacancies_work_hours_check:
        'Только известные объёмы работы (`WORK_HOURS`).',
      vacancies_contract_types_check:
        'Только известные формы найма (`CONTRACT_TYPES`).',
      vacancies_salary_period_check:
        'Только известные периоды вилки (`SALARY_PERIODS`).',
      vacancies_salary_source_check:
        'Только известные источники вилки (`SALARY_SOURCES`).',
      vacancies_experience_years_min_check:
        'Больше 30 лет опыта — ошибка разбора.',
      vacancies_languages_check: 'Языки — массив JSON.',
      vacancies_duplicate_of_id_check: 'Вакансия не дубль самой себя.',
      vacancies_search_vector_index: 'Полнотекстовый поиск (GIN).',
      vacancies_feed_index: 'Лента открытых оригиналов по дате публикации.',
      vacancies_salary_month_min_usd_index:
        'Фильтр и сортировка по нижней границе зарплаты.',
      vacancies_salary_month_max_usd_index:
        'Фильтр и сортировка по верхней границе зарплаты.',
      vacancies_fingerprint_index: 'Кандидаты в дубли.',
      vacancies_duplicate_of_id_index:
        'Дубли оригинала и `SET NULL` при удалении оригинала.',
      vacancies_company_id_index:
        'Вакансии компании и проверка `RESTRICT` при удалении компании.',
      vacancies_occupation_id_index: 'Фильтр по профессии.',
      vacancies_source_index: 'Фильтр по виду источника.',
    },
  }),
  describeTable(vacancySkills, {
    table:
      'Навык вакансии: как в тексте и, если узнан, ссылка на справочник `skills`. Пишет разбор вакансии в порядке ответа модели; `skill_id` пока NULL.',
    columns: {
      vacancyId: 'Вакансия; навыки удаляются вместе с ней.',
      position: 'Порядок навыка в вакансии, с 0.',
      raw: 'Навык словами текста.',
      required: '`true` — обязателен, `false` — «будет плюсом».',
      skillId:
        'Навык справочника; NULL — не узнан, поэтому удалённый из справочника навык снова становится неузнанным.',
    },
    constraints: {
      vacancy_skills_skill_id_index:
        'Вакансии с навыком и `SET NULL` при удалении навыка.',
    },
  }),
  describeTable(vacancyLocations, {
    table:
      'Место вакансии, сведённое к гео-справочнику: регион, страна или город вместе со страной. Нераспознанное место хранится только текстом; «откуда угодно» строкой не хранится, а ставит `vacancies.is_remote_from_anywhere`.',
    columns: {
      vacancyId: 'Вакансия; места удаляются вместе с ней.',
      position: 'Номер места в списке мест, который вернула модель, с 0.',
      role: '`office` — где офис, `hiring` — откуда можно работать удалённо.',
      resolution:
        'Итог разбора места: `resolved`, `partial` (распознано менее точное поле, например страна без города), `not_found`, `ambiguous`.',
      regionCode: 'Регион, если место — регион найма.',
      countryCode: 'Страна места; у города — страна города.',
      cityId:
        'Город; ссылается на `geo_cities` вместе с `country_code`, поэтому страна места совпадает со страной города.',
      raw: 'Место словами текста: «Berlin (hybrid)».',
    },
    constraints: {
      vacancy_locations_role_check:
        'Только известные роли места (`VACANCY_LOCATION_ROLES`).',
      vacancy_locations_resolution_check:
        'Только известные итоги разбора (`VACANCY_LOCATION_RESOLUTIONS`).',
      vacancy_locations_region_exclusive_check:
        'Регион исключает страну и город.',
      vacancy_locations_city_country_check: 'У города есть страна.',
      vacancy_locations_unresolved_check:
        'У нераспознанного места нет ссылок, у распознанного есть хотя бы одна.',
      vacancy_locations_raw_check: 'Текст места не пустой.',
      vacancy_locations_country_code_index:
        'Фильтр вакансий по стране и проверка ссылки при удалении страны.',
      vacancy_locations_region_code_index:
        'Фильтр вакансий по региону и проверка ссылки при удалении региона.',
      vacancy_locations_city_id_index:
        'Фильтр вакансий по городу и проверка ссылки при удалении города.',
    },
  }),
];
