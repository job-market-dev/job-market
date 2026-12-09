export const GEO_ALIAS_SOURCES = ['geonames', 'manual'] as const;
export type GeoAliasSource = (typeof GEO_ALIAS_SOURCES)[number];
