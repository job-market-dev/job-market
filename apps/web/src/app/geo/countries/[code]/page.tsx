import { ancestors, isCountryCode } from '@job-market/geo';
import type { CountryCode } from '@job-market/geo';
import { Anchor, Text } from '@mantine/core';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { AliasesTable } from '../../aliases-table.tsx';
import { runGeoQuery } from '../../geo-runtime.ts';
import { getCountry } from '../../place-data.ts';
import type { CountryDetails } from '../../place-data.ts';
import {
  AncestorChain,
  activeMembers,
  CONTINENTS,
  Field,
  Fields,
  LoadError,
  PageHeader,
  RegionBadges,
  codesOf,
  Section,
  formatNumber,
} from '../../ui.tsx';
import { CitiesSection } from './cities-section.tsx';
import { loadCountrySearch } from './country-url.ts';

type CountryPageProps = Readonly<{
  params: Promise<Readonly<{ code: string }>>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

function CountryFields({
  code,
  details,
}: Readonly<{ code: CountryCode; details: CountryDetails }>): ReactNode {
  const { country, regions, allRegions } = details;
  return (
    <Fields>
      <Field label="Ключ места">
        <Text ff="monospace">country:{country.code}</Text>
      </Field>
      <Field label="Название (ru)">{country.nameRu}</Field>
      <Field label="Название (en)">{country.nameEn}</Field>
      <Field label="ISO alpha-2 / alpha-3">
        <Text ff="monospace">{`${country.code} / ${country.iso3}`}</Text>
      </Field>
      <Field label="Континент">
        {CONTINENTS[country.continent] ?? country.continent}
      </Field>
      <Field label="Население">{formatNumber(country.population)}</Field>
      <Field label="GeoNames id">
        <Anchor href={`https://www.geonames.org/${String(country.geonameId)}`}>
          {country.geonameId}
        </Anchor>
      </Field>
      <Field label="Регионы найма">
        <RegionBadges codes={codesOf(regions)} regions={allRegions} />
      </Field>
      <Field label="Предки">
        <AncestorChain
          places={ancestors(
            { kind: 'country', code },
            activeMembers(allRegions),
          )}
          regions={allRegions}
        />
      </Field>
    </Fields>
  );
}

export default async function CountryPage({
  params,
  searchParams,
}: CountryPageProps): Promise<ReactNode> {
  const { code: rawCode } = await params;
  const code = rawCode.toUpperCase();
  if (!isCountryCode(code)) notFound();
  const { page: rawPage, city } = await loadCountrySearch(searchParams);
  const page = Math.max(rawPage, 1);
  const name = city.trim();

  const details = await runGeoQuery(
    getCountry(code, { page, name }),
    'Geo country',
    { action: 'getCountry', code },
  );
  if (details === null) notFound();
  if (details instanceof Error) {
    return <LoadError message="Не удалось загрузить страну" />;
  }

  return (
    <>
      <PageHeader title={details.country.nameRu}>
        <Anchor href="/geo#countries">Страны</Anchor>
        <Text>{code}</Text>
      </PageHeader>
      <CountryFields code={code} details={details} />
      <CitiesSection
        countryCode={code}
        cities={details}
        page={page}
        name={name}
      />
      <Section title={`Названия: ${String(details.aliases.length)}`}>
        <AliasesTable aliases={details.aliases} />
      </Section>
    </>
  );
}
