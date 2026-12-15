import { describeTable } from '../../describe-table.ts';
import { currencyRates } from './currency-rate.ts';

export const currencyRateDescriptions = [
  describeTable(currencyRates, {
    table:
      'Курс валюты к доллару на день: по нему считаются `vacancies.salary_month_min_usd` и `salary_month_max_usd`.',
    columns: {
      date: 'День курса.',
      currency: 'Код валюты ISO 4217.',
      usdRate: 'Сколько USD стоит единица валюты.',
    },
    constraints: {
      currency_rates_currency_check:
        'Код валюты — три заглавные буквы ISO 4217.',
      currency_rates_usd_rate_check: 'Курс положительный.',
    },
  }),
];
