import { apiBoardsDescriptions } from './api-boards/api-boards.description.ts';
import { companyDescriptions } from './company/company.description.ts';
import { currencyRateDescriptions } from './currency-rate/currency-rate.description.ts';
import { evalConfigDescriptions } from './eval-config/eval-config.description.ts';
import { geoDescriptions } from './geo/geo.description.ts';
import { occupationDescriptions } from './occupation/occupation.description.ts';
import { skillDescriptions } from './skill/skill.description.ts';
import { vacancyDescriptions } from './vacancy/vacancy.description.ts';

export const tableDescriptions = [
  ...vacancyDescriptions,
  ...companyDescriptions,
  ...occupationDescriptions,
  ...skillDescriptions,
  ...currencyRateDescriptions,
  ...geoDescriptions,
  ...apiBoardsDescriptions,
  ...evalConfigDescriptions,
];
