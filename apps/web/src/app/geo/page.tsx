import { Stack, Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';

import { getOverview } from './geo-data.ts';
import type { CountrySummary, GeoOverview } from './geo-data.ts';
import { runGeoQuery } from './geo-runtime.ts';
import { loadGeoSearch } from './geo-url.ts';
import {
  ContinentFilter,
  CountriesTable,
  RegionsTable,
  Totals,
} from './overview-tables.tsx';
import { PlaceSearch } from './place-search.tsx';
import { LoadError, Section } from './ui.tsx';

type GeoPageProps = Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

function onContinent(
  countries: readonly CountrySummary[],
  continent: string | null,
): readonly CountrySummary[] {
  return continent === null
    ? countries
    : countries.filter((country) => country.continent === continent);
}

function Directory({
  overview,
  continent,
}: Readonly<{ overview: GeoOverview; continent: string | null }>): ReactNode {
  return (
    <>
      <Section title="Регионы найма">
        <Text size="sm" c="dimmed">
          От узких к широким. Регион покрывает другой, если в нём есть все
          страны другого.
        </Text>
        <RegionsTable regions={overview.regions} />
      </Section>
      <Section title="Страны" id="countries">
        <ContinentFilter countries={overview.countries} continent={continent} />
        <CountriesTable
          countries={onContinent(overview.countries, continent)}
          regions={overview.regions}
        />
      </Section>
    </>
  );
}

export default async function GeoPage({
  searchParams,
}: GeoPageProps): Promise<ReactNode> {
  const { q, continent } = await loadGeoSearch(searchParams);
  const query = q.trim();

  const overview = await runGeoQuery(getOverview(), 'Geo overview', {
    action: 'getOverview',
  });

  return (
    <>
      <Stack gap="xs">
        <Title order={1}>Гео-справочник</Title>
        <Text c="dimmed">
          Регионы найма, страны, города и их названия. У каждого места — своя
          страница: состав, предки и названия, по которым его находит разбор.
        </Text>
      </Stack>
      {overview instanceof Error ? (
        <LoadError message="Не удалось загрузить справочник" />
      ) : (
        <Totals totals={overview.totals} />
      )}
      <Section title="Поиск места">
        <PlaceSearch query={query} />
      </Section>
      {overview instanceof Error ? null : (
        <Directory overview={overview} continent={continent} />
      )}
    </>
  );
}
