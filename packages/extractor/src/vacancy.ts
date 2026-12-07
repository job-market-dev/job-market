import {
  EMPLOYMENT_TYPES,
  HIRING_PARTIES,
  LANGUAGE_LEVELS,
  LOCATION_ROLES,
  SALARY_PERIODS,
  SENIORITIES,
  WORKPLACES,
} from '@job-market/db/values';
import { Schema } from 'effect';

import { occupationEnum } from './occupations.ts';
import type { OccupationNode } from './occupations.ts';

const HTTP_PROTOCOLS = new Set(['http:', 'https:']);
const EMAIL_SHAPE =
  /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/u;

function isHttpUrl(value: string): boolean {
  const url = URL.parse(value);
  return url !== null && HTTP_PROTOCOLS.has(url.protocol);
}

const httpUrl = Schema.String.check(
  Schema.makeFilter(isHttpUrl, { message: 'Invalid URL' }),
);

const emailAddress = Schema.String.check(
  Schema.makeFilter((email: string) => EMAIL_SHAPE.test(email), {
    message: 'Invalid email',
  }),
);

const describe =
  (description: string) =>
  <S extends Schema.Top>(schema: S): S['Rebuild'] =>
    schema.annotate({ description });

const salarySchema = Schema.Struct({
  min: Schema.Finite.pipe(
    Schema.NullOr,
    describe('Нижняя граница вилки; «от 5000» — только min'),
  ),
  max: Schema.Finite.pipe(
    Schema.NullOr,
    describe('Верхняя граница вилки; «до 5000» — только max'),
  ),
  currency: Schema.String.pipe(
    Schema.NullOr,
    describe('Код ISO 4217 заглавными: EUR, USD'),
  ),
  period: Schema.Literals(SALARY_PERIODS).pipe(Schema.NullOr),
  raw: Schema.String.pipe(
    describe('Зарплата дословно как в посте: «€80–95k + equity»'),
  ),
  gross: Schema.Boolean.pipe(
    Schema.NullOr,
    describe(
      'true — сумма до налогов (gross), false — на руки (net); null — текст не говорит',
    ),
  ),
}).check(
  Schema.makeFilter(
    (salary: Readonly<{ min: number | null; max: number | null }>) =>
      salary.min === null || salary.max === null || salary.min <= salary.max
        ? undefined
        : { path: ['min'], issue: 'min больше max' },
  ),
);

const applySchema = Schema.Struct({
  urls: Schema.Array(httpUrl).pipe(
    describe('Ссылки на отклик или описание вакансии'),
  ),
  emails: Schema.Array(emailAddress.pipe(describe('Адрес почты'))),
  directMessage: Schema.Boolean.pipe(
    describe('Просят написать автору в личку или в комментарии'),
  ),
});

const placeSchema = Schema.Struct({
  role: Schema.Literals(LOCATION_ROLES).pipe(
    describe(
      'office — где офис или где работать на месте; hiring — откуда можно работать удалённо',
    ),
  ),
  city: Schema.String.pipe(
    Schema.NullOr,
    describe('Город словами текста; null, если не назван'),
  ),
  country: Schema.String.pipe(
    Schema.NullOr,
    describe('Страна словами текста; null, если не названа'),
  ),
  region: Schema.String.pipe(
    Schema.NullOr,
    describe(
      'Регион найма из списка регионов или словами текста: «ЕС», «Europe», «worldwide»; null, если не назван',
    ),
  ),
  raw: Schema.String.pipe(
    describe('Фрагмент текста, из которого взято место: «Remote from EU»'),
  ),
});
export type ModelPlace = typeof placeSchema.Type;

const languageSchema = Schema.Struct({
  code: Schema.String.pipe(describe('Код ISO 639-1 строчными: en, de, ru')),
  level: Schema.Literals(LANGUAGE_LEVELS).pipe(
    Schema.NullOr,
    describe('Уровень по CEFR или native; null — не назван'),
  ),
});

const listItems = (what: string) =>
  Schema.Array(Schema.String).pipe(
    describe(
      `${what}: пункт — одна фраза из текста на его языке, без маркера списка`,
    ),
  );

const roleFieldsOutsideOccupationTree = {
  title: Schema.String.pipe(
    describe('Название роли как в посте, без эмодзи и хэштегов'),
  ),
  company: Schema.String.pipe(
    Schema.NullOr,
    describe('Компания, в которую нанимают; null, если не названа'),
  ),
  companyUrl: httpUrl.pipe(
    Schema.NullOr,
    describe(
      'Сайт компании или её страница в LinkedIn, если ссылка есть в посте; не ссылка на отклик',
    ),
  ),
  hiringParty: Schema.Literals(HIRING_PARTIES).pipe(
    describe('Нанимает сама компания или агентство/рекрутёр'),
  ),
  suggestedOccupation: Schema.String.pipe(
    Schema.NullOr,
    describe(
      'Профессия словами, только если подходящего листа в дереве нет и ты выбрал узел выше; иначе null',
    ),
  ),
  seniority: Schema.Literals(SENIORITIES).pipe(Schema.NullOr),
  experienceYearsMin: Schema.Finite.pipe(
    Schema.NullOr,
    describe(
      'Нижняя граница лет опыта: «5+ years» → 5, «от 2 до 4 лет» → 2; null — числа нет',
    ),
  ),
  workplace: Schema.Literals(WORKPLACES).pipe(
    Schema.NullOr,
    describe('Формат работы; null, если не сказано'),
  ),
  places: Schema.Array(placeSchema).pipe(
    describe(
      'Места: одно место — одна запись; регион не разворачивай в страны',
    ),
  ),
  employmentTypes: Schema.Array(Schema.Literals(EMPLOYMENT_TYPES)),
  salary: salarySchema.pipe(Schema.NullOr),
  equity: Schema.Boolean.pipe(
    Schema.NullOr,
    describe('true — обещают опцион или долю в компании; null — не сказано'),
  ),
  skills: Schema.Array(Schema.String).pipe(
    describe(
      'Обязательные навыки и технологии, каноническим написанием: React, PostgreSQL',
    ),
  ),
  niceSkills: Schema.Array(Schema.String).pipe(
    describe('Навыки «будет плюсом», «nice to have», «желательно»'),
  ),
  languages: Schema.Array(languageSchema).pipe(
    describe('Языки, которые требуют от кандидата'),
  ),
  relocation: Schema.Boolean.pipe(
    Schema.NullOr,
    describe('Помогают с переездом; null, если не сказано'),
  ),
  visaSponsorship: Schema.Boolean.pipe(Schema.NullOr),
  apply: applySchema,
  summary: Schema.String.pipe(
    describe(
      'Одно-два предложения на русском: чем занимается команда и что делать на роли',
    ),
  ),
  responsibilities: listItems('Что делать на роли'),
  requirements: listItems('Что нужно уметь и знать, кроме навыков из skills'),
  benefits: listItems('Что дают: условия, бонусы'),
};

function modelVacancySchema(tree: readonly OccupationNode[]) {
  const occupationIds = occupationEnum(tree);
  if (occupationIds.length === 0) {
    throw new Error('Occupation tree has no root');
  }
  return Schema.Struct({
    ...roleFieldsOutsideOccupationTree,
    occupation: Schema.Literals(occupationIds).pipe(
      describe(
        'Id самого конкретного узла дерева профессий, который подтверждает текст',
      ),
    ),
  }).check(
    Schema.makeFilter((vacancy: Readonly<{ title: string }>) =>
      vacancy.title.trim() === ''
        ? { path: ['title'], issue: 'Пустое название роли' }
        : undefined,
    ),
  );
}

export function vacancySchema(tree: readonly OccupationNode[]) {
  return Schema.Struct({
    vacancies: Schema.Array(modelVacancySchema(tree))
      .check(
        Schema.makeFilter(
          (vacancies: readonly unknown[]) => vacancies.length > 0,
          { message: 'Вакансия без единой роли' },
        ),
      )
      .pipe(describe('Каждая отдельная роль из поста — отдельный элемент')),
  });
}

export type ModelVacancy = ReturnType<typeof modelVacancySchema>['Type'];
