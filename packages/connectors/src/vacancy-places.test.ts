import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { ExtractedRole } from '@job-market/extractor';
import type { ResolvedPlace } from '@job-market/geo/server';

import { locateRoles } from './vacancy-places.ts';

type PlaceWords = ExtractedRole['places'][number];

const BERLIN = 2_950_159;

function place(role: PlaceWords['role'], raw: string): PlaceWords {
  return { role, city: null, country: null, region: null, raw };
}

const berlin: ResolvedPlace = {
  status: 'resolved',
  place: { kind: 'city', id: BERLIN, countryCode: 'DE' },
  city: { name: 'Berlin', nameRu: 'Берлин', nameEn: null },
};

const eu: ResolvedPlace = {
  status: 'resolved',
  place: { kind: 'region', code: 'eu' },
  city: null,
};

const anywhere: ResolvedPlace = {
  status: 'resolved',
  place: { kind: 'anywhere' },
  city: null,
};

describe('locateRoles', () => {
  test('each role gets the rows of its own places', () => {
    const located = locateRoles(
      [
        {
          places: [
            place('office', 'Berlin, Germany'),
            place('hiring', 'remote из ЕС'),
          ],
        },
        { places: [] },
        { places: [place('hiring', 'EU')] },
      ],
      [berlin, eu, eu],
    );

    assert.deepEqual(located, [
      {
        places: [
          {
            role: 'office',
            raw: 'Berlin, Germany',
            resolution: 'resolved',
            cityId: BERLIN,
            countryCode: 'DE',
          },
          {
            role: 'hiring',
            raw: 'remote из ЕС',
            resolution: 'resolved',
            regionCode: 'eu',
          },
        ],
        isRemoteFromAnywhere: false,
        locations: ['Berlin, Germany', 'remote из ЕС'],
      },
      { places: [], isRemoteFromAnywhere: false, locations: [] },
      {
        places: [
          {
            role: 'hiring',
            raw: 'EU',
            resolution: 'resolved',
            regionCode: 'eu',
          },
        ],
        isRemoteFromAnywhere: false,
        locations: ['EU'],
      },
    ]);
  });

  test('worldwide for hiring is a flag, not a row; worldwide for an office is dropped', () => {
    const [hiring, office] = locateRoles(
      [
        { places: [place('hiring', 'Remote, worldwide')] },
        { places: [place('office', 'Worldwide')] },
      ],
      [anywhere, anywhere],
    );

    assert.deepEqual(hiring, {
      places: [],
      isRemoteFromAnywhere: true,
      locations: ['Remote, worldwide'],
    });
    assert.deepEqual(office, {
      places: [],
      isRemoteFromAnywhere: false,
      locations: [],
    });
  });

  test('a country found by a less precise field is written as partial', () => {
    const [located] = locateRoles(
      [{ places: [place('office', 'Берлин')] }],
      [
        {
          status: 'partial',
          place: { kind: 'country', code: 'FR' },
          city: null,
          unresolved: { field: 'city', text: 'Берлин', reason: 'not_found' },
        },
      ],
    );

    assert.deepEqual(located?.places, [
      {
        role: 'office',
        raw: 'Берлин',
        resolution: 'partial',
        countryCode: 'FR',
      },
    ]);
  });

  test('a region found by a less precise field is written as resolved', () => {
    const [located] = locateRoles(
      [{ places: [place('hiring', 'Нарния, EU')] }],
      [
        {
          status: 'partial',
          place: { kind: 'region', code: 'eu' },
          city: null,
          unresolved: { field: 'country', text: 'Нарния', reason: 'not_found' },
        },
      ],
    );

    assert.deepEqual(located?.places, [
      {
        role: 'hiring',
        raw: 'Нарния, EU',
        resolution: 'resolved',
        regionCode: 'eu',
      },
    ]);
  });

  test('an unresolved place keeps only its text and reason', () => {
    const [located] = locateRoles(
      [{ places: [place('office', 'Alexandria')] }],
      [{ status: 'unresolved', reason: 'ambiguous' }],
    );

    assert.deepEqual(located, {
      places: [{ role: 'office', raw: 'Alexandria', resolution: 'ambiguous' }],
      isRemoteFromAnywhere: false,
      locations: ['Alexandria'],
    });
  });
});
