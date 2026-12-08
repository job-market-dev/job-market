import { defineRelations } from 'drizzle-orm';

import * as schema from './schema/index.ts';

export const relations = defineRelations(schema, (r) => ({
  sources: {
    publications: r.many.publications(),
  },
  authors: {
    publications: r.many.publications(),
  },
  publications: {
    source: r.one.sources({ from: r.publications.sourceId, to: r.sources.id }),
    author: r.one.authors({ from: r.publications.authorId, to: r.authors.id }),
    duplicateOf: r.one.publications({
      from: r.publications.duplicateOfId,
      to: r.publications.id,
      alias: 'duplicate',
    }),
    duplicates: r.many.publications({ alias: 'duplicate' }),
    vacancies: r.many.vacancies(),
  },
  vacancies: {
    publication: r.one.publications({
      from: r.vacancies.publicationId,
      to: r.publications.id,
    }),
    occupation: r.one.occupations({
      from: r.vacancies.occupationId,
      to: r.occupations.id,
    }),
    employer: r.one.companies({
      from: r.vacancies.companyId,
      to: r.companies.id,
    }),
    places: r.many.vacancyLocations(),
  },
  vacancyLocations: {
    vacancy: r.one.vacancies({
      from: r.vacancyLocations.vacancyId,
      to: r.vacancies.id,
    }),
    region: r.one.geoRegions({
      from: r.vacancyLocations.regionCode,
      to: r.geoRegions.code,
    }),
    country: r.one.geoCountries({
      from: r.vacancyLocations.countryCode,
      to: r.geoCountries.code,
    }),
    city: r.one.geoCities({
      from: r.vacancyLocations.cityId,
      to: r.geoCities.id,
    }),
  },
  companies: {
    keys: r.many.companyKeys(),
    vacancies: r.many.vacancies(),
  },
  companyKeys: {
    company: r.one.companies({
      from: r.companyKeys.companyId,
      to: r.companies.id,
    }),
  },
  occupations: {
    parent: r.one.occupations({
      from: r.occupations.parentId,
      to: r.occupations.id,
      alias: 'parent',
    }),
    children: r.many.occupations({ alias: 'parent' }),
    vacancies: r.many.vacancies(),
  },
}));
