import type { Vacancy, vacancyLocations } from '@job-market/database';
import type { SalarySource, VacancySource } from '@job-market/database/values';
import {
  CONTRACT_TYPES,
  HIRING_PARTIES,
  LANGUAGE_LEVELS,
  SALARY_PERIODS,
  SENIORITIES,
  WORK_HOURS,
  WORKPLACES,
} from '@job-market/database/values';
import { Schema } from 'effect';

import type { VacancyFilters } from './filters.ts';

const MAX_EXPERIENCE_YEARS = 30;
const LANGUAGE_CODE = /^[a-z]{2}$/u;
const HTTP_PROTOCOLS = new Set(['http:', 'https:']);

const describe =
  (description: string) =>
  <S extends Schema.Top>(schema: S): S['Rebuild'] =>
    schema.annotate({ description });

const languageCode = Schema.String.check(
  Schema.makeFilter((code: string) => LANGUAGE_CODE.test(code), {
    message: 'Код языка — две строчные буквы ISO 639-1',
  }),
);

const httpUrl = Schema.String.check(
  Schema.makeFilter(
    (value: string) => {
      const url = URL.parse(value);
      return url !== null && HTTP_PROTOCOLS.has(url.protocol);
    },
    { message: 'Ссылка не http(s)' },
  ),
);

const nonEmptyText = Schema.String.check(
  Schema.makeFilter((text: string) => text.trim() !== '', {
    message: 'Пустой текст',
  }),
);

export type Seniority = typeof Seniority.Type;
export const Seniority = Schema.Literals(SENIORITIES);
export type Workplace = typeof Workplace.Type;
export const Workplace = Schema.Literals(WORKPLACES);
export type WorkHours = typeof WorkHours.Type;
export const WorkHours = Schema.Literals(WORK_HOURS);
export type ContractType = typeof ContractType.Type;
export const ContractType = Schema.Literals(CONTRACT_TYPES);
const HiringParty = Schema.Literals(HIRING_PARTIES);
const SalaryPeriod = Schema.Literals(SALARY_PERIODS);
const LanguageLevel = Schema.Literals(LANGUAGE_LEVELS);

export type Salary = typeof Salary.Type;
export const Salary = Schema.Struct({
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
    describe('Код валюты ISO 4217 заглавными: EUR, USD'),
  ),
  period: SalaryPeriod.pipe(Schema.NullOr),
  raw: Schema.String.pipe(
    Schema.NullOr,
    describe('Зарплата дословно как в тексте: «$120,000 – $150,000 USD»'),
  ),
  gross: Schema.Boolean.pipe(
    Schema.NullOr,
    describe('true — до налогов, false — на руки; null — текст не говорит'),
  ),
});

export const PlaceWords = Schema.Struct({
  raw: Schema.String.pipe(
    describe('Место дословно как в тексте: «Berlin, Germany», «Remote — EU»'),
  ),
  country: Schema.String.pipe(
    Schema.NullOr,
    describe('Страна словами текста: «Germany», «UK»; null — страны нет'),
  ),
  city: Schema.String.pipe(
    Schema.NullOr,
    describe('Город словами текста: «Berlin», «Питер»; null — города нет'),
  ),
  region: Schema.String.pipe(
    Schema.NullOr,
    describe(
      'Регион найма словами текста, когда место — регион, а не страна или город: «EU», «Европа», «DACH», «LATAM»; работа из любой страны — «Worldwide». Страну сюда не клади; null — региона нет',
    ),
  ),
  remote: Schema.Boolean.pipe(
    describe('true — из этого места работают удалённо, false — это офис'),
  ),
});

const experienceYearsMin = Schema.Int.check(
  Schema.makeFilter(
    (years: number) => years >= 0 && years <= MAX_EXPERIENCE_YEARS,
    { message: `Опыт — от 0 до ${MAX_EXPERIENCE_YEARS} лет` },
  ),
);

const listItems = (what: string) =>
  Schema.Array(Schema.String).pipe(
    describe(`${what}: пункт — одна фраза текста на его языке, без маркера`),
  );

export type VacancyFields = typeof VacancyFields.Type;
export const VacancyFields = Schema.Struct({
  title: nonEmptyText.pipe(describe('Название роли как в вакансии')),
  company: Schema.String.pipe(
    Schema.NullOr,
    describe('Компания, в которую нанимают; null, если не названа'),
  ),
  companyUrl: httpUrl.pipe(
    Schema.NullOr,
    describe('Сайт компании, если ссылка есть в тексте; не ссылка на отклик'),
  ),
  occupationId: Schema.String.pipe(
    Schema.NullOr,
    describe(
      'id профессии из списка профессий в инструкции; null, если ни одна не подходит',
    ),
  ),
  suggestedOccupation: Schema.String.pipe(
    Schema.NullOr,
    describe(
      'Профессия словами, если ни одна из списка не подходит; иначе null',
    ),
  ),
  hiringParty: HiringParty.pipe(
    describe(
      'employer — нанимает сама компания, agency — агентство или рекрутёр, unknown — не понять',
    ),
  ),
  language: languageCode.pipe(
    describe('Язык текста вакансии, код ISO 639-1 строчными: en, de, ru'),
  ),
  seniorities: Schema.Array(Seniority).pipe(
    describe(
      'Грейды роли; «Middle/Senior» — два значения, стажировка — intern',
    ),
  ),
  experienceYearsMin: experienceYearsMin.pipe(
    Schema.NullOr,
    describe(
      `Нижняя граница лет опыта, целое от 0 до ${MAX_EXPERIENCE_YEARS}: «5+ years» → 5; null — числа нет`,
    ),
  ),
  workplace: Workplace.pipe(
    Schema.NullOr,
    describe('Формат работы; null, если не сказано'),
  ),
  places: Schema.Array(PlaceWords).pipe(
    describe('Места вакансии по порядку: офисы и откуда можно работать'),
  ),
  workHours: Schema.Array(WorkHours).pipe(
    describe('Полная или частичная занятость'),
  ),
  contractTypes: Schema.Array(ContractType).pipe(
    describe(
      'employee — штат, contractor — контракт или B2B, freelance — проект, temporary — срочный найм',
    ),
  ),
  salary: Salary.pipe(
    Schema.NullOr,
    describe('Базовая вилка из текста; null, если зарплаты в тексте нет'),
  ),
  equity: Schema.Boolean.pipe(
    Schema.NullOr,
    describe('true — обещают опцион или долю; null — не сказано'),
  ),
  languages: Schema.Array(
    Schema.Struct({
      code: languageCode.pipe(describe('Код ISO 639-1 строчными')),
      level: LanguageLevel.pipe(describe('Уровень по CEFR или native')),
    }),
  ).pipe(
    describe(
      'Языки, которые требуют от кандидата; язык без названного уровня не включай',
    ),
  ),
  relocation: Schema.Boolean.pipe(
    Schema.NullOr,
    describe('Помогают с переездом; null — не сказано'),
  ),
  visaSponsorship: Schema.Boolean.pipe(
    Schema.NullOr,
    describe('Спонсируют визу; null — не сказано'),
  ),
  apply: Schema.Struct({
    urls: Schema.Array(httpUrl).pipe(describe('Ссылки на отклик')),
    emails: Schema.Array(Schema.String).pipe(
      describe('Адреса почты для отклика'),
    ),
    directMessage: Schema.Boolean.pipe(
      describe('Просят написать рекрутёру в личные сообщения'),
    ),
  }),
  summary: Schema.String.pipe(
    describe(
      'Одно-два предложения на русском: чем занимается команда и что делать на роли',
    ),
  ),
  responsibilities: listItems('Что делать на роли'),
  requirements: listItems('Что нужно уметь и знать'),
  benefits: listItems('Что дают: условия, бонусы'),
});

export class GeoError extends Schema.TaggedError<GeoError>()('GeoError', {
  cause: Schema.Defect(),
}) {}

export type NewVacancyLocation = Omit<
  typeof vacancyLocations.$inferInsert,
  'vacancyId'
>;

export type LocatedPlaces = {
  readonly locations: readonly NewVacancyLocation[];
  readonly isRemoteFromAnywhere: boolean;
  readonly raws: readonly string[];
};

export type NewVacancy = {
  readonly source: VacancySource;
  readonly sourceUrl: string;
  readonly sourceName: string;
  readonly postedAt: Date;
  readonly expiresAt: Date | null;
  readonly companyId: string | null;
  readonly places: LocatedPlaces;
  readonly salarySource: SalarySource | null;
  readonly sourceDescription: string;
  readonly fields: typeof VacancyFields.Type;
};

export type OccupationLeaf = {
  readonly id: string;
  readonly path: readonly string[];
  readonly description: string;
};

export const VACANCY_PAGE_SIZE = 20;

export type ListedVacancy = Pick<
  Vacancy,
  | 'id'
  | 'title'
  | 'sourceUrl'
  | 'sourceName'
  | 'company'
  | 'postedAt'
  | 'workplace'
  | 'locations'
  | 'seniorities'
  | 'workHours'
  | 'contractTypes'
  | 'salaryMin'
  | 'salaryMax'
  | 'salaryCurrency'
  | 'salaryPeriod'
  | 'hiringParty'
  | 'relocation'
  | 'visaSponsorship'
  | 'equity'
  | 'summary'
>;

export type VacancyPage = {
  readonly vacancies: readonly ListedVacancy[];
  readonly total: number;
};

export type FilterCounts = { readonly [value: string]: number };

export type CompanyOption = { readonly id: string; readonly name: string };

export type VacancyFacets = {
  readonly [Param in keyof VacancyFilters]: FilterCounts;
} & { readonly companies: readonly CompanyOption[] };
