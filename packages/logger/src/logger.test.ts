import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect, Logger as EffectLogger, Schema } from 'effect';

import { writingTo } from './effect-logger.ts';
import {
  configureLogContext,
  createLogger,
  readLoggerOptions,
} from './logger.ts';
import type { LoggerOptions } from './logger.ts';

type Entry = Readonly<Record<string, unknown>>;

function isEntry(value: unknown): value is Entry {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asEntry(value: unknown): Entry {
  assert.ok(isEntry(value), `Expected an object, got ${String(value)}`);
  return value;
}

function capture(options: Omit<LoggerOptions, 'write'> = {}) {
  const entries: Entry[] = [];
  const logger = createLogger({
    ...options,
    write: (line) => {
      entries.push(asEntry(JSON.parse(line)));
    },
  });
  const at = (index: number): Entry => asEntry(entries[index]);
  return { logger, entries, at };
}

describe('createLogger (json)', () => {
  test('writes message, level label and fields', () => {
    const { logger, entries, at } = capture();
    logger.info('Actor run started', { runId: 'r1' });

    assert.equal(entries.length, 1);
    assert.equal(at(0)['msg'], 'Actor run started');
    assert.equal(at(0)['level'], 'info');
    assert.equal(at(0)['runId'], 'r1');
    assert.equal(typeof at(0)['time'], 'string');
  });

  test('writes a message without fields', () => {
    const { logger, at } = capture();
    logger.error('boom');
    assert.equal(at(0)['msg'], 'boom');
    assert.equal(at(0)['level'], 'error');
  });

  test('passes a non-Error err through as is', () => {
    const { logger, at } = capture();
    logger.error('odd failure', { err: { code: 'E42' } });
    assert.deepEqual(at(0)['err'], { code: 'E42' });
  });
});

class VacancyWriteError extends Schema.TaggedError<VacancyWriteError>()(
  'VacancyWriteError',
  { vacancyId: Schema.String },
) {}

describe('PinoLoggerLayer record', () => {
  test('writes message, fields, annotations, request context and the failure as err', () => {
    configureLogContext(() => ({ traceId: 't1' }));
    const { logger, entries, at } = capture();
    const program = Effect.fail(
      new VacancyWriteError({ vacancyId: 'v1' }),
    ).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning(
          'Vacancy write failed',
          { source: 'greenhouse' },
          cause,
        ),
      ),
      Effect.annotateLogs({ module: 'engine' }),
      Effect.provide(EffectLogger.layer([writingTo(logger)])),
    );
    Effect.runSync(program);
    configureLogContext(() => ({}));

    assert.equal(entries.length, 1);
    assert.equal(at(0)['level'], 'warn');
    assert.equal(at(0)['msg'], 'Vacancy write failed');
    assert.equal(at(0)['source'], 'greenhouse');
    assert.equal(at(0)['module'], 'engine');
    assert.equal(at(0)['traceId'], 't1');
    const err = asEntry(at(0)['err']);
    assert.equal(err['_tag'], 'VacancyWriteError');
    assert.equal(err['message'], 'VacancyWriteError');
    assert.equal(err['vacancyId'], 'v1');
  });

  test('writes an Error argument as err', () => {
    const { logger, at } = capture();
    Effect.runSync(
      Effect.logError(
        'Write failed',
        new VacancyWriteError({ vacancyId: 'v2' }),
      ).pipe(Effect.provide(EffectLogger.layer([writingTo(logger)]))),
    );
    assert.equal(at(0)['msg'], 'Write failed');
    assert.equal(at(0)['vacancyId'], undefined);
    assert.equal(asEntry(at(0)['err'])['vacancyId'], 'v2');
  });
});

describe('readLoggerOptions', () => {
  test('defaults to info and pretty outside production', () => {
    assert.deepEqual(readLoggerOptions({}), {
      level: 'info',
      format: 'pretty',
    });
  });

  test('defaults to json in production', () => {
    assert.deepEqual(readLoggerOptions({ NODE_ENV: 'production' }), {
      level: 'info',
      format: 'json',
    });
  });

  test('reads LOG_LEVEL and LOG_FORMAT', () => {
    assert.deepEqual(
      readLoggerOptions({ LOG_LEVEL: 'debug', LOG_FORMAT: 'json' }),
      {
        level: 'debug',
        format: 'json',
      },
    );
  });

  test('ignores unknown values', () => {
    assert.deepEqual(
      readLoggerOptions({
        LOG_LEVEL: 'verbose',
        LOG_FORMAT: 'xml',
        NODE_ENV: 'production',
      }),
      { level: 'info', format: 'json' },
    );
  });
});
