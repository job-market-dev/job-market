import { Db } from '@job-market/database';
import {
  Alert,
  Anchor,
  Stack,
  Table,
  TableScrollContainer,
  TableTbody,
  TableTd,
  TableTh,
  TableThead,
  TableTr,
  Text,
  Title,
} from '@mantine/core';
import { Effect } from 'effect';
import type { ReactNode } from 'react';

import { runEffect, runtimeFor } from '../../runtime.ts';
import { PageLinks } from '../page-links.tsx';
import { VACANCIES_PAGE_SIZE, loadVacancyPage } from './vacancies-data.ts';
import type { VacancyItem } from './vacancies-data.ts';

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

function webUrl(url: string): string | undefined {
  const parsed = URL.parse(url);
  return parsed?.protocol === 'http:' || parsed?.protocol === 'https:'
    ? parsed.href
    : undefined;
}

function VacancyTitle({
  title,
  url,
}: Readonly<{ title: string; url: string }>): ReactNode {
  const href = webUrl(url);
  if (href === undefined) return title;
  return (
    <Anchor href={href} target="_blank" rel="noopener noreferrer">
      {title}
    </Anchor>
  );
}

function VacancyRow({
  vacancy,
}: Readonly<{ vacancy: VacancyItem }>): ReactNode {
  return (
    <TableTr>
      <TableTd>
        <VacancyTitle title={vacancy.title} url={vacancy.url} />
      </TableTd>
      <TableTd>{vacancy.company}</TableTd>
      <TableTd>
        {vacancy.locations.length === 0 ? '—' : vacancy.locations.join(', ')}
      </TableTd>
      <TableTd>{vacancy.publishedOn}</TableTd>
    </TableTr>
  );
}

function VacanciesTable({
  vacancies,
}: Readonly<{ vacancies: readonly VacancyItem[] }>): ReactNode {
  return (
    <TableScrollContainer minWidth={800}>
      <Table striped highlightOnHover withTableBorder>
        <TableThead>
          <TableTr>
            <TableTh>Вакансия</TableTh>
            <TableTh>Компания</TableTh>
            <TableTh>Где</TableTh>
            <TableTh>Опубликована</TableTh>
          </TableTr>
        </TableThead>
        <TableTbody>
          {vacancies.map((vacancy) => (
            <VacancyRow key={vacancy.id} vacancy={vacancy} />
          ))}
        </TableTbody>
      </Table>
    </TableScrollContainer>
  );
}

function VacanciesContent({
  vacancies,
  total,
  page,
}: Readonly<{
  vacancies: readonly VacancyItem[];
  total: number;
  page: number;
}>): ReactNode {
  if (total === 0) return <Text c="dimmed">Вакансий пока нет</Text>;
  const pages = Math.ceil(total / VACANCIES_PAGE_SIZE);
  return (
    <>
      <Text>Всего: {NUMBER.format(total)}</Text>
      {vacancies.length === 0 ? (
        <Text c="dimmed">На этой странице вакансий нет</Text>
      ) : (
        <VacanciesTable vacancies={vacancies} />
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
    loadVacancyPage(page).pipe(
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
          vacancies={result.vacancies}
          total={result.total}
          page={page}
        />
      )}
    </Stack>
  );
}
