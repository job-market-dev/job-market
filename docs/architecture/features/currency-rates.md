# Курсы валют

Раз в сутки Vercel Cron загружает курсы всех валют к доллару в `currency_rates`: по ним вакансия при записи получает вилку в USD за месяц.

## Сценарий

```mermaid
sequenceDiagram
  participant C as Vercel Cron
  participant R as route cron/currency-rates
  participant F as refreshCurrencyRates
  participant CF as CurrencyRateFetcher
  participant API as Currency API
  participant DB as Db

  C->>R: GET с Bearer CRON_SECRET, раз в сутки
  alt нет или неверный секрет
    R-->>C: 401
  else секрет верный
    R->>F: runEffect
    F->>CF: fetchUsdRates()
    CF->>API: GET currencies/usd.json, таймаут 30 с
    API-->>CF: date и единиц валюты за 1 USD
    CF-->>F: date и USD за единицу валюты
    opt курсы есть
      F->>DB: upsert currency_rates по date и currency
    end
    alt сбой загрузки, разбора или записи
      R-->>C: 500, прежние курсы остаются
    else успех
      R-->>C: 200 и date, currencies
    end
  end
```

## Данные

| Таблица | Как | Зачем |
| --- | --- | --- |
| [`currency_rates`](../database.md#currency_rates) | пишет | Курс валюты к доллару на дату ответа API. |

## Правила

- **В таблицу пишется обратный курс.** API отдаёт единиц валюты за 1 USD, а строка хранит USD за единицу валюты — сколько долларов в одной единице.
- **Берутся только коды из трёх строчных латинских букв с конечным курсом больше нуля.** Длинные тикеры криптовалют не примет `CHECK` таблицы, а трёхбуквенные (`btc`) проходят как валюта; код приводится к верхнему регистру.
- **Дата строки — поле `date` ответа, а не день запуска.** Повторная загрузка за тот же день обновляет строки по `(date, currency)`, а не добавляет новые.
- **Сбой не трогает таблицу.** Ответ разбирается `Schema` целиком до записи, запись — один upsert; ответ не 2xx или дольше 30 с — тоже сбой. Вакансии тогда берут последний прежний курс (`latestUsdRate`).
- **Пустой список курсов — не сбой.** В базу запроса нет, роут отвечает 200 с `currencies: 0`.
- **Старые курсы не удаляются, записанные вилки не пересчитываются.** USD за месяц у вакансии считается один раз при её записи.

## Код

- `apps/web/src/app/api/cron/currency-rates/route.ts` — точка входа: проверка секрета, рантайм, ответ.
- `apps/web/src/app/api/cron/cron-secret.ts` — проверка `CRON_SECRET`, общая для кронов.
- `apps/web/vercel.json` — расписание крона, `30 3 * * *`.
- `packages/vacancies/src/currency-rates.ts` — `refreshCurrencyRates` и `latestUsdRate`.
- `packages/vacancies/src/currency-rate-fetcher.ts` — сервис `CurrencyRateFetcher`: запрос к API и разбор ответа.
