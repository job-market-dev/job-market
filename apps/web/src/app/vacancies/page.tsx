import { Vacancies } from '@job-market/vacancies';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Grid,
  GridCol,
  Group,
  Mark,
  Stack,
  Text,
  Title,
  Tooltip,
} from '@mantine/core';
import { DateTime, Effect } from 'effect';
import type { ReactNode } from 'react';

import { runEffect, runtimeFor } from '../../runtime.ts';
import { PageLinks } from '../page-links.tsx';
import { loadVacancySearch, serializeSearch } from './vacancy-filters-url.ts';
import {
  FilterColumn,
  FilterPills,
  VacancySearch,
} from './vacancy-filters.tsx';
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

const vacanciesRuntime = runtimeFor(Vacancies.Vacancies.layer);

const FILTERS_SPAN = { base: 12, md: 3 };

const RESULTS_SPAN = { base: 12, md: 9 };

type VacanciesPageProps = Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

function TitleParts({
  parts,
}: Readonly<{ parts: readonly Vacancies.TitlePart[] }>): ReactNode {
  return parts.map(({ text, match }, index) =>
    match ? (
      // oxlint-disable-next-line react/no-array-index-key -- куски названия не переставляются, а текст может повторяться
      <Mark key={index}>{text}</Mark>
    ) : (
      text
    ),
  );
}

function VacancyTitle({
  parts,
  href,
}: Readonly<{
  parts: readonly Vacancies.TitlePart[];
  href: string | undefined;
}>): ReactNode {
  if (href === undefined) return <TitleParts parts={parts} />;
  return (
    <Anchor href={href} target="_blank" rel="noopener noreferrer" inherit>
      <TitleParts parts={parts} />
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
}: Readonly<{ vacancy: Vacancies.ListedVacancy; now: Date }>): ReactNode {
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
          <VacancyTitle parts={vacancy.titleParts} href={href} />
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
}: Readonly<{
  vacancies: readonly Vacancies.ListedVacancy[];
  now: Date;
}>): ReactNode {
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
  searched,
  query,
  companies,
}: Readonly<{
  vacancies: readonly Vacancies.ListedVacancy[];
  total: number;
  page: number;
  now: Date;
  filters: Vacancies.VacancyFilters;
  searched: boolean;
  query: string;
  companies: readonly Vacancies.CompanyOption[];
}>): ReactNode {
  if (total === 0) {
    return (
      <>
        <FilterPills filters={filters} companies={companies} />
        <Text c="dimmed">
          {searched ? 'Ничего не найдено' : 'Вакансий не найдено'}
        </Text>
      </>
    );
  }
  const pages = Math.ceil(total / Vacancies.VACANCY_PAGE_SIZE);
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
        <PageLinks page={Math.min(page, pages)} total={pages} query={query} />
      ) : null}
    </>
  );
}

const loadVacanciesPage = Effect.fn('loadVacanciesPage')(function* (
  filters: Vacancies.VacancyFilters,
  page: number,
  search: Vacancies.SearchQuery,
) {
  const vacancies = yield* Vacancies.Vacancies;
  const { vacancyPage, facets } = yield* Effect.all(
    {
      vacancyPage: vacancies.list(filters, page, search),
      facets: vacancies.facets(filters, { q: search.q, in: search.in }),
    },
    { concurrency: 'unbounded' },
  );
  const now = yield* DateTime.now;
  return { vacancyPage, facets, now: DateTime.toDate(now) };
});

export default async function VacanciesPage({
  searchParams,
}: VacanciesPageProps): Promise<ReactNode> {
  const {
    page: rawPage,
    q,
    in: scope,
    sort,
    ...filters
  } = await loadVacancySearch(searchParams);
  const page = Math.max(rawPage, 1);
  const result = await runEffect(
    vacanciesRuntime,
    loadVacanciesPage(filters, page, { q, in: scope, sort }),
    {
      module: 'vacancies',
      name: 'Vacancies page',
      annotations: { page },
    },
  );

  return (
    <Stack gap="lg">
      <Title order={1}>Вакансии</Title>
      <VacancySearch key={q} q={q} scope={scope} sort={sort} />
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
                searched={q !== ''}
                query={serializeSearch({
                  ...filters,
                  q,
                  in: scope,
                  sort,
                }).slice(1)}
                companies={result.facets.companies}
              />
            )}
          </Stack>
        </GridCol>
      </Grid>
    </Stack>
  );
}
