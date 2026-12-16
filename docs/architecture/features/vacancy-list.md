# Список вакансий

Пользователь открывает `/vacancies` и видит открытые вакансии, собранные с досок, карточками по 20, новые сверху.

## Сценарий

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
  participant U as Пользователь
  participant P as page /vacancies
  participant L as loadVacancyPage
  participant DB as Db
  U->>+P: GET /vacancies?page=N
  P->>P: неверный page, берём первую страницу
  P->>+L: loadVacancyPage(N)
  par страница
    L->>+DB: SELECT provider_vacancies, boards, companies WHERE closed_at IS NULL, 20 штук со сдвигом
    DB-->>-L: до 20 вакансий, новые сверху
  and счётчик
    L->>+DB: SELECT count(*) provider_vacancies WHERE closed_at IS NULL
    DB-->>-L: число открытых
  end
  alt запросы прошли
    L-->>P: вакансии и total
    alt открытых вакансий нет
      P-->>U: Вакансий пока нет
    else страница за последней
      P-->>U: счётчик, сообщение и переключатель страниц
    else обычный случай
      P-->>U: счётчик, карточки и переключатель страниц
    end
  else сбой базы
    L-->>-P: Error, сбой в логе
    P-->>-U: Не удалось загрузить вакансии
  end
```

## Данные

| Таблица | Как | Зачем |
| --- | --- | --- |
| [`api_boards.provider_vacancies`](../database.md#api_boardsprovider_vacancies) | читает | Сами вакансии: название, ссылка, места, зарплата, дата. |
| [`api_boards.boards`](../database.md#api_boardsboards) | читает | Провайдер доски — источник в карточке. |
| [`companies`](../database.md#companies) | читает | Название компании. |

## Правила

- **Список строится из сырых строк `provider_vacancies`, а не из `vacancies`.** Открытая — `closed_at IS NULL`, то же условие у счётчика; `expires_at` не учитывается. `closed_at` сейчас никто не ставит, поэтому в списке и вакансии, пропавшие с доски.
- **Порядок — `published_at DESC`, затем `id`.** Неверный `?page` (не целое положительное число) — первая страница, страница за последней — сообщение и переключатель без падения.
- **Ссылка на вакансию — только `http:` и `https:`.** `url` приходит с доски без проверки схемы; другая схема оставляет название текстом и убирает кнопку «Откликнуться».
- **Зарплата — в валюте и периоде источника, без пересчёта в USD.** `Intl.NumberFormat` с валютой — только для кода из трёх латинских букв, иначе код показывается как есть после чисел.
- **Дата — относительная, по дням в UTC.** «Сейчас» берёт эффект страницы на сервере, поэтому пояс браузера на показ не влияет; дата в будущем — «сегодня».
- **Рендер на каждый запрос, без кэша** (`dynamic = 'force-dynamic'`).

## Код

- `apps/web/src/app/vacancies/` — страница, её layout, запросы (`vacancies-data.ts`) и форматирование карточки (`vacancy-format.ts`).
- `apps/web/src/app/page-links.tsx` — переключатель страниц, им пользуется и гео-справочник.
- `apps/web/src/app/page.tsx` — главная: только ссылки на `/geo` и `/vacancies`.
