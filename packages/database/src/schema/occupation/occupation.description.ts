import { describeTable } from '../../describe-table.ts';
import { occupations } from './occupation.ts';

export const occupationDescriptions = [
  describeTable(occupations, {
    table:
      'Узел дерева профессий: домен, направление или конкретная профессия. Корень один — `root`, он же «отнести некуда».',
    columns: {
      id: 'Slug узла: `frontend`.',
      parentId:
        'Родитель узла. NULL только у `root`; узлы архивируются, а не удаляются.',
      name: 'Название для людей.',
      description:
        'Определение узла для модели: часть промпта разбора вакансии.',
      archivedAt:
        'Когда узел архивирован. Архивный узел не предлагается модели.',
      createdAt: 'Когда узел добавили.',
      updatedAt: 'Когда строку меняли последний раз.',
    },
    constraints: {
      occupations_id_check:
        'Slug: латинская строчная буква, затем строчные буквы, цифры и `_`.',
      occupations_single_root_check: 'Корень один, и это `root`.',
      occupations_parent_id_index:
        'Дети узла и проверка ссылки при удалении родителя.',
    },
  }),
];
