import type {
  ContractType,
  Seniority,
  WorkHours,
  Workplace,
} from '@job-market/database/values';
import type { Vacancies } from '@job-market/vacancies/client';

export const SENIORITY_LABELS: Readonly<Record<Seniority, string>> = {
  intern: 'Стажёр',
  junior: 'Junior',
  middle: 'Middle',
  senior: 'Senior',
  lead: 'Lead',
  principal: 'Principal',
  head: 'Head',
};

export const GRADE_LABELS: Readonly<Record<Vacancies.Grade, string>> = {
  ...SENIORITY_LABELS,
  unknown: 'Не указан',
};

export const WORKPLACE_LABELS: Readonly<Record<Workplace, string>> = {
  remote: 'Удалённо',
  hybrid: 'Гибрид',
  onsite: 'В офисе',
};

export const ANYWHERE_LABELS: Readonly<Record<Vacancies.AnywhereFlag, string>> =
  {
    '1': 'Удалённо из любой страны',
  };

export const WORK_HOURS_LABELS: Readonly<Record<WorkHours, string>> = {
  full_time: 'Полная занятость',
  part_time: 'Частичная занятость',
};

export const CONTRACT_TYPE_LABELS: Readonly<Record<ContractType, string>> = {
  employee: 'Штат',
  contractor: 'Контракт, B2B',
  freelance: 'Фриланс, проект',
  temporary: 'Срочный найм',
};

export const EXTRA_LABELS: Readonly<Record<Vacancies.ExtraFlag, string>> = {
  relocation: 'Релокация',
  visa: 'Виза',
  equity: 'Опционы',
  no_agency: 'Без кадровых агентств',
};

export const PERKS = [
  { field: 'relocation', label: EXTRA_LABELS.relocation },
  { field: 'visaSponsorship', label: EXTRA_LABELS.visa },
  { field: 'equity', label: EXTRA_LABELS.equity },
] as const;

export const AGENCY_LABEL = 'Агентство';

export const POSTED_LABELS: Readonly<Record<Vacancies.PostedPeriod, string>> = {
  '1d': 'За сутки',
  '3d': 'За 3 дня',
  '7d': 'За неделю',
  '30d': 'За месяц',
};

export const SEARCH_SCOPE_LABELS: Readonly<
  Record<Vacancies.SearchScope, string>
> = {
  all: 'Везде',
  title: 'В названии',
};

export const SEARCH_SORT_LABELS: Readonly<
  Record<Vacancies.SearchSort, string>
> = {
  relevance: 'По релевантности',
  new: 'Сначала новые',
};
