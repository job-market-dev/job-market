import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { fileURLToPath } from 'node:url';

import type { GeonamesSources } from './geonames.ts';

const GEONAMES_DUMP_URL = 'https://download.geonames.org/export/dump/';

const GEONAMES_FILES = [
  'countryInfo.txt',
  'cities15000.zip',
  'alternateNamesV2.zip',
] as const;
const cacheDir = fileURLToPath(
  new URL('../node_modules/.cache/geonames', import.meta.url),
);

type GeonamesFile = (typeof GEONAMES_FILES)[number];

type DownloadOptions = {
  readonly cacheDir: string;
  readonly baseUrl: string;
  readonly refresh: boolean;
};

export async function downloadGeonames(
  files: readonly GeonamesFile[],
  options: DownloadOptions,
): Promise<string[]> {
  await mkdir(options.cacheDir, { recursive: true }).catch((cause: unknown) => {
    throw downloadError(options.cacheDir, cause);
  });

  const results = await Promise.allSettled(
    files.map(async (file) => {
      const path = join(options.cacheDir, file);
      if (options.refresh || !(await isFile(path))) {
        await downloadFile(new URL(file, options.baseUrl).href, path, file);
      }
      return path;
    }),
  );
  return results.map((result) => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
}

async function isFile(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => null);
  return info?.isFile() ?? false;
}

async function downloadFile(
  url: string,
  path: string,
  file: GeonamesFile,
): Promise<void> {
  const partial = `${path}.part`;
  try {
    const response = await fetch(url);
    if (!response.ok || response.body === null) {
      throw new Error(`GET ${url} answered ${String(response.status)}`);
    }
    const expected = Number(response.headers.get('content-length'));
    const body = Readable.fromWeb(
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- fetch отдаёт тот же поток, но с типом из lib.dom
      response.body as WebReadableStream<Uint8Array>,
    );
    await pipeline(body, createWriteStream(partial));
    const { size } = await stat(partial);
    if (Number.isFinite(expected) && expected > 0 && size !== expected) {
      throw new Error(`Got ${String(size)} bytes of ${String(expected)}`);
    }
    await rename(partial, path);
  } catch (cause) {
    await rm(partial, { force: true });
    throw downloadError(file, cause);
  }
}

function downloadError(file: string, cause: unknown): Error {
  return new Error(`Download of GeoNames file ${file} failed`, { cause });
}

export async function openGeonamesSources(
  refresh: boolean,
): Promise<GeonamesSources> {
  const [countryInfo, cities, alternateNames] = await downloadGeonames(
    GEONAMES_FILES,
    { cacheDir, baseUrl: GEONAMES_DUMP_URL, refresh },
  );
  if (
    countryInfo === undefined ||
    cities === undefined ||
    alternateNames === undefined
  ) {
    throw new Error('downloadGeonames returned fewer paths than files');
  }
  return {
    countryInfo: lines(createReadStream(countryInfo)),
    cities: zipLines(cities, 'cities15000.txt'),
    alternateNames: zipLines(alternateNames, 'alternateNamesV2.txt'),
  };
}

async function* lines(input: NodeJS.ReadableStream): AsyncGenerator<string> {
  yield* createInterface({ input, crlfDelay: Infinity });
}

async function* zipLines(zip: string, entry: string): AsyncGenerator<string> {
  const child = spawn('unzip', ['-p', zip, entry], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exit = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  yield* lines(child.stdout);
  const code = await exit;
  if (code !== 0)
    throw new Error(`unzip -p ${zip} ${entry} exited with ${String(code)}`);
}
