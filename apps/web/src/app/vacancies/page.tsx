import { VACANCY_PAGE_SIZE, Vacancies } from '@job-market/vacancies';
import type {
  CompanyOption,
  ListedVacancy,
  VacancyFilters,
} from '@job-market/vacancies';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Grid,
  GridCol,
  Group,
  Stack,
  Text,
  Title,
  Tooltip,
} from '@mantine/core';
import { DateTime, Effect } from 'effect';
import type { ReactNode } from 'react';

import { runEffect, runtimeFor } from '../../runtime.ts';
import { PageLinks } from '../page-links.tsx';
import { parseFilters, serializeFilters } from './vacancy-filters-url.ts';
import type { SearchParams } from './vacancy-filters-url.ts';
import { FilterColumn, FilterPills } from './vacancy-filters.tsx';
import {
  cardFactsOf,
  exactDate,
  formatSalary,
  foundVacancies,
  relativeDate,
  webUrl,
} from './vacancy-format.ts';
import { AGENCY_LABEL } from './vacancy-labels.ts';

export const dynamic = 'force-dynamic';

const vacanciesRuntime = runtimeFor(Vacancies.layer);

const FILTERS_SPAN = { base: 12, md: 3 };

const RESULTS_SPAN = { base: 12, md: 9 };

type VacanciesPageProps = Readonly<{
  searchParams: Promise<SearchParams>;
}>;

function readPage(value: SearchParams[string]): number {
  const page = typeof value === 'string' ? Number(value) : 1;
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

function VacancyTitle({
  title,
  href,
}: Readonly<{ title: string; href: string | undefined }>): ReactNode {
  if (href === undefined) return title;
  return (
    <Anchor href={href} target="_blank" rel="noopener noreferrer" inherit>
      {title}
    </Anchor>
  );
}

function Badges({
  labels,
  color,
}: Readonly<{ labels: readonly string[]; color: string }>): ReactNode {
  return labels.map((label) => (
    <Badge key={label} variant="light" color={color} tt="none">
      {label}
    </Badge>
  ));
}

function VacancyCard({
  vacancy,
  now,
}: Readonly<{ vacancy: ListedVacancy; now: Date }>): ReactNode {
  const href = webUrl(vacancy.sourceUrl);
  const salary = formatSalary({
    min: vacancy.salaryMin,
    max: vacancy.salaryMax,
    currency: vacancy.salaryCurrency,
    period: vacancy.salaryPeriod,
  });
  const facts = cardFactsOf(vacancy);
  const tagCount =
    facts.grades.length + facts.employment.length + facts.perks.length;
  return (
    <Card withBorder padding="lg" radius="md">
      <Stack gap="xs">
        <Title order={2} size="h4">
          <VacancyTitle title={vacancy.title} href={href} />
        </Title>
        {salary === undefined ? (
          <Text c="dimmed">Зарплата не указана</Text>
        ) : (
          <Text fw={600}>{salary}</Text>
        )}
        {vacancy.company === null && !facts.agency ? null : (
          <Group gap="xs">
            {vacancy.company === null ? null : <Text>{vacancy.company}</Text>}
            {facts.agency ? (
              <Badge size="xs" variant="outline" color="gray" tt="none">
                {AGENCY_LABEL}
              </Badge>
            ) : null}
          </Group>
        )}
        {facts.place === undefined ? null : (
          <Text size="sm" c="dimmed">
            {facts.place}
          </Text>
        )}
        {tagCount === 0 ? null : (
          <Group gap="xs">
            <Badges labels={facts.grades} color="blue" />
            <Badges labels={facts.employment} color="gray" />
            <Badges labels={facts.perks} color="teal" />
          </Group>
        )}
        <Text size="sm" lineClamp={2}>
          {vacancy.summary}
        </Text>
        <Group justify="space-between" align="center">
          <Text size="sm" c="dimmed">
            <Tooltip label={exactDate(vacancy.postedAt)}>
              <Text span inherit>
                {relativeDate(vacancy.postedAt, now)}
              </Text>
            </Tooltip>
            {' · '}
            {vacancy.sourceName}
          </Text>
          {href === undefined ? null : (
            <Button
              component="a"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
            >
              Откликнуться
            </Button>
          )}
        </Group>
      </Stack>
    </Card>
  );
}

function VacancyCards({
  vacancies,
  now,
}: Readonly<{ vacancies: readonly ListedVacancy[]; now: Date }>): ReactNode {
  return (
    <Stack gap="md">
      {vacancies.map((vacancy) => (
        <VacancyCard key={vacancy.id} vacancy={vacancy} now={now} />
      ))}
    </Stack>
  );
}

function VacanciesContent({
  vacancies,
  total,
  page,
  now,
  filters,
  companies,
}: Readonly<{
  vacancies: readonly ListedVacancy[];
  total: number;
  page: number;
  now: Date;
  filters: VacancyFilters;
  companies: readonly CompanyOption[];
}>): ReactNode {
  if (total === 0) {
    return (
      <>
        <FilterPills filters={filters} companies={companies} />
        <Text c="dimmed">Вакансий не найдено</Text>
      </>
    );
  }
  const pages = Math.ceil(total / VACANCY_PAGE_SIZE);
  return (
    <>
      <Text>{foundVacancies(total)}</Text>
      <FilterPills filters={filters} companies={companies} />
      {vacancies.length === 0 ? (
        <Text c="dimmed">На этой странице вакансий нет</Text>
      ) : (
        <VacancyCards vacancies={vacancies} now={now} />
      )}
      {pages > 1 || page > pages ? (
        <PageLinks
          page={Math.min(page, pages)}
          total={pages}
          query={serializeFilters(filters)}
        />
      ) : null}
    </>
  );
}

const loadVacanciesPage = Effect.fn('loadVacanciesPage')(function* (
  filters: VacancyFilters,
  page: number,
) {
  const vacancies = yield* Vacancies;
  const now = yield* DateTime.now;
  const { vacancyPage, facets } = yield* Effect.all(
    {
      vacancyPage: vacancies.list(filters, page, now),
      facets: vacancies.facets(filters, now),
    },
    { concurrency: 'unbounded' },
  );
  return { vacancyPage, facets, now: DateTime.toDate(now) };
});

export default async function VacanciesPage({
  searchParams,
}: VacanciesPageProps): Promise<ReactNode> {
  const search = await searchParams;
  const page = readPage(search['page']);
  const filters = parseFilters(search);
  const result = await runEffect(
    vacanciesRuntime,
    loadVacanciesPage(filters, page),
    {
      module: 'vacancies',
      name: 'Vacancies page',
      annotations: { page },
    },
  );

  return (
    <Stack gap="lg">
      <Title order={1}>Вакансии</Title>
      <Grid gap="xl">
        <GridCol span={FILTERS_SPAN}>
          <FilterColumn
            filters={filters}
            facets={result instanceof Error ? undefined : result.facets}
          />
        </GridCol>
        <GridCol span={RESULTS_SPAN}>
          <Stack gap="lg">
            {result instanceof Error ? (
              <Alert color="red" title="Ошибка" role="alert">
                Не удалось загрузить вакансии
              </Alert>
            ) : (
              <VacanciesContent
                vacancies={result.vacancyPage.vacancies}
                total={result.vacancyPage.total}
                page={page}
                now={result.now}
                filters={filters}
                companies={result.facets.companies}
              />
            )}
          </Stack>
        </GridCol>
      </Grid>
    </Stack>
  );
}
