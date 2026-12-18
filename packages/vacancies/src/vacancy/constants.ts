import { SENIORITIES } from '@job-market/database/values';

export const VACANCY_PAGE_SIZE = 20;

export const POSTED_PERIODS = ['1d', '3d', '7d', '30d'] as const;

export const GRADES = [...SENIORITIES, 'unknown'] as const;

export const ANYWHERE_FLAGS = ['1'] as const;

export const EXTRA_FLAGS = [
  'relocation',
  'visa',
  'equity',
  'no_agency',
] as const;

export const SEARCH_SCOPES = ['all', 'title'] as const;

export const SEARCH_SORTS = ['relevance', 'new'] as const;
