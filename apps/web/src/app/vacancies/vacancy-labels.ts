import type {
  ContractType,
  Seniority,
  WorkHours,
  Workplace,
} from '@job-market/database/values';

export const SENIORITY_LABELS: Readonly<Record<Seniority, string>> = {
  intern: 'Стажёр',
  junior: 'Junior',
  middle: 'Middle',
  senior: 'Senior',
  lead: 'Lead',
  principal: 'Principal',
  head: 'Head',
};

export const WORKPLACE_LABELS: Readonly<Record<Workplace, string>> = {
  remote: 'Удалённо',
  hybrid: 'Гибрид',
  onsite: 'В офисе',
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

export const PERKS = [
  { field: 'relocation', label: 'Релокация' },
  { field: 'visaSponsorship', label: 'Виза' },
  { field: 'equity', label: 'Опционы' },
] as const;

export const AGENCY_LABEL = 'Агентство';
