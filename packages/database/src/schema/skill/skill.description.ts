import { describeTable } from '../../describe-table.ts';
import { skills } from './skill.ts';

export const skillDescriptions = [
  describeTable(skills, {
    table: 'Справочник навыков, на который ссылаются навыки вакансий.',
    columns: {
      id: 'Id навыка.',
      slug: 'Ключ навыка: `react`, `postgresql`.',
      name: 'Название для людей: «React».',
    },
    constraints: {
      skills_slug_unique: 'Один навык — один ключ.',
    },
  }),
];
