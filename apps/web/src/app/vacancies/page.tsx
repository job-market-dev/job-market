import { Db } from '@job-market/database';
import {
  Alert,
  Anchor,
  Button,
  Card,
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
import { VACANCIES_PAGE_SIZE, loadVacancyPage } from './vacancies-data.ts';
import type { VacancyItem } from './vacancies-data.ts';
import {
  exactDate,
  formatSalary,
  providerName,
  relativeDate,
  webUrl,
} from './vacancy-format.ts';

export const dynamic = 'force-dynamic';

const vacanciesRuntime = runtimeFor(Db.layer);

const NUMBER = new Intl.NumberFormat('ru');

type SearchValue = string | readonly string[] | undefined;

type VacanciesPageProps = Readonly<{
  searchParams: Promise<Readonly<Record<string, SearchValue>>>;
}>;

function readPage(value: SearchValue): number {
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

function VacancyCard({
  vacancy,
  now,
}: Readonly<{ vacancy: VacancyItem; now: Date }>): ReactNode {
  const href = webUrl(vacancy.url);
  const salary = formatSalary({
    min: vacancy.salaryMin,
    max: vacancy.salaryMax,
    currency: vacancy.salaryCurrency,
    period: vacancy.salaryPeriod,
  });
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
        <Text>{vacancy.company}</Text>
        {vacancy.locations.length === 0 ? null : (
          <Text size="sm" c="dimmed">
            {vacancy.locations.join(', ')}
          </Text>
        )}
        <Group justify="space-between" align="center">
          <Text size="sm" c="dimmed">
            <Tooltip label={exactDate(vacancy.publishedAt)}>
              <Text span inherit>
                {relativeDate(vacancy.publishedAt, now)}
              </Text>
            </Tooltip>
            {' · '}
            {providerName(vacancy.provider)}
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
}: Readonly<{ vacancies: readonly VacancyItem[]; now: Date }>): ReactNode {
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
}: Readonly<{
  vacancies: readonly VacancyItem[];
  total: number;
  page: number;
  now: Date;
}>): ReactNode {
  if (total === 0) return <Text c="dimmed">Вакансий пока нет</Text>;
  const pages = Math.ceil(total / VACANCIES_PAGE_SIZE);
  return (
    <>
      <Text>Всего: {NUMBER.format(total)}</Text>
      {vacancies.length === 0 ? (
        <Text c="dimmed">На этой странице вакансий нет</Text>
      ) : (
        <VacancyCards vacancies={vacancies} now={now} />
      )}
      {pages > 1 || page > pages ? (
        <PageLinks page={Math.min(page, pages)} total={pages} query="" />
      ) : null}
    </>
  );
}

export default async function VacanciesPage({
  searchParams,
}: VacanciesPageProps): Promise<ReactNode> {
  const page = readPage((await searchParams)['page']);
  const result = await runEffect(
    vacanciesRuntime,
    Effect.all({
      vacancyPage: loadVacancyPage(page),
      now: DateTime.nowAsDate,
    }).pipe(
      Effect.tapCause((cause) =>
        Effect.logError('Не удалось загрузить вакансии', cause),
      ),
      Effect.annotateLogs({ module: 'vacancies', page }),
    ),
  );

  return (
    <Stack gap="lg">
      <Title order={1}>Вакансии</Title>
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
        />
      )}
    </Stack>
  );
}
