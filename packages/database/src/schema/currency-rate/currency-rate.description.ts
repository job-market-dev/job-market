import { describeTable } from '../../describe-table.ts';
import { currencyRates } from './currency-rate.ts';

export const currencyRateDescriptions = [
  describeTable(currencyRates, {
    table:
      'Курс валюты к доллару на день: по нему считаются `vacancies.salary_month_min_usd` и `salary_month_max_usd`.',
    columns: {
      date: 'День курса.',
      currency:
        'Трёхбуквенный код валюты заглавными: ISO 4217, но проходят и трёхбуквенные тикеры криптовалют из API курсов.',
      usdRate: 'Сколько USD стоит единица валюты.',
    },
    constraints: {
      currency_rates_currency_check:
        'Код валюты — три заглавные латинские буквы.',
      currency_rates_usd_rate_check: 'Курс положительный.',
    },
  }),
];
