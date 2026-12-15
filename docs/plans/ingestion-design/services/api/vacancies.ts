import type { Context, Effect, Schema } from 'effect';

export const Seniority = Schema.Literals([
  'intern', 'junior', 'middle', 'senior', 'lead', 'principal', 'head',
]);
export const Workplace = Schema.Literals(['remote', 'hybrid', 'onsite']);
export const WorkHours = Schema.Literals(['full_time', 'part_time']);
export const ContractType = Schema.Literals(['employee', 'contractor', 'freelance', 'temporary']);
export const HiringParty = Schema.Literals(['employer', 'agency', 'unknown']);
export const SalaryPeriod = Schema.Literals(['hour', 'day', 'week', 'month', 'year']);

export const PlaceWords = Schema.Struct({
  raw: Schema.String,
  country: Schema.NullOr(Schema.String),
  city: Schema.NullOr(Schema.String),
  region: Schema.NullOr(Schema.String),
  remote: Schema.Boolean,
});
export type PlaceWords = typeof PlaceWords.Type;

export const Salary = Schema.Struct({
  min: Schema.NullOr(Schema.Number),
  max: Schema.NullOr(Schema.Number),
  currency: Schema.NullOr(Schema.String),
  period: Schema.NullOr(SalaryPeriod),
  raw: Schema.NullOr(Schema.String),
  gross: Schema.NullOr(Schema.Boolean),
});
export type Salary = typeof Salary.Type;

export const VacancyFields = Schema.Struct({
  title: Schema.String.annotate({ description: 'Название роли как в вакансии.' }),
  company: Schema.NullOr(Schema.String),
  companyUrl: Schema.NullOr(Schema.String),
  hiringParty: HiringParty,
  occupationId: Schema.NullOr(Schema.String),
  suggestedOccupation: Schema.NullOr(Schema.String),
  language: Schema.String,
  seniorities: Schema.Array(Seniority),
  experienceYearsMin: Schema.NullOr(Schema.Int),
  workplace: Schema.NullOr(Workplace),
  places: Schema.Array(PlaceWords),
  workHours: Schema.Array(WorkHours),
  contractTypes: Schema.Array(ContractType),
  salary: Schema.NullOr(Salary),
  equity: Schema.NullOr(Schema.Boolean),
  skills: Schema.Array(Schema.Struct({ raw: Schema.String, required: Schema.Boolean })),
  languages: Schema.Array(Schema.Struct({ code: Schema.String, level: Schema.String })),
  relocation: Schema.NullOr(Schema.Boolean),
  visaSponsorship: Schema.NullOr(Schema.Boolean),
  apply: Schema.Struct({
    urls: Schema.Array(Schema.String),
    emails: Schema.Array(Schema.String),
    directMessage: Schema.Boolean,
  }),
  summary: Schema.String,
  responsibilities: Schema.Array(Schema.String),
  requirements: Schema.Array(Schema.String),
  benefits: Schema.Array(Schema.String),
});
export type VacancyFields = typeof VacancyFields.Type;

export declare const normalizeSalary: (salary: Salary) => Salary | undefined;

export type VacancySource = 'api';
export type VacancyDraft = {
  readonly vacancyId: string | null;
  readonly source: VacancySource;
  readonly sourceUrl: string;
  readonly sourceName: string;
  readonly postedAt: Date;
  readonly companyId: string | null;
  readonly fields: VacancyFields;
  readonly places: LocatedPlaces;
};
export class VacancyStore extends Context.Service<VacancyStore, {
  readonly save: (
    draft: VacancyDraft,
  ) => Effect.Effect<{ readonly vacancyId: string; readonly duplicateOfId: string | null }, EffectDrizzleQueryError>;
  readonly close: (vacancyIds: readonly string[]) => Effect.Effect<void, EffectDrizzleQueryError>;
}>()('@job-market/vacancies/VacancyStore') {
  static readonly layer: Layer<VacancyStore, never, Db>;
}

export class GeoError extends Schema.TaggedError<GeoError>()('GeoError', {
  cause: Schema.Defect(),
}) {}
export class VacancyLocator extends Context.Service<VacancyLocator, {
  readonly locate: (places: readonly PlaceWords[]) => Effect.Effect<LocatedPlaces, GeoError>;
}>()('@job-market/vacancies/VacancyLocator') {
  static readonly layer: Layer<VacancyLocator, never, Db>;
}

export type OccupationLeaf = {
  readonly id: string;
  readonly path: readonly string[];
  readonly description: string;
};
export class OccupationCatalog extends Context.Service<OccupationCatalog, {
  readonly tree: Effect.Effect<readonly OccupationLeaf[], EffectDrizzleQueryError>;
  readonly resolve: (occupationId: string | null) => Effect.Effect<string, EffectDrizzleQueryError>;
}>()('@job-market/vacancies/OccupationCatalog') {
  static readonly layer: Layer<OccupationCatalog, never, Db>;
}
