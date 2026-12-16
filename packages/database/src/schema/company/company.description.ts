import { describeTable } from '../../describe-table.ts';
import { companies } from './company.ts';

export const companyDescriptions = [
  describeTable(companies, {
    table: 'Компания-работодатель: владелец досок и компания вакансий.',
    columns: {
      id: 'Id компании.',
      name: 'Название для людей.',
      createdAt: 'Когда компанию добавили.',
      updatedAt: 'Когда строку меняли последний раз.',
    },
    constraints: {
      companies_name_check: 'Название не пустое.',
    },
  }),
];
