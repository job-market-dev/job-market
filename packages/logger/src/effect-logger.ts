import { Cause, Layer, Logger as EffectLogger, References } from 'effect';
import type { LogLevel as EffectLogLevel } from 'effect';

import { log, readLoggerOptions } from './logger.ts';
import type { LogLevel, Logger } from './logger.ts';

const PINO_LEVEL = {
  All: 'debug',
  Trace: 'debug',
  Debug: 'debug',
  Info: 'info',
  Warn: 'warn',
  Error: 'error',
  Fatal: 'error',
  None: 'error',
} as const satisfies Record<
  EffectLogLevel.LogLevel,
  'debug' | 'info' | 'warn' | 'error'
>;

const EFFECT_MINIMUM_LEVEL = {
  debug: 'Debug',
  info: 'Info',
  warn: 'Warn',
  error: 'Error',
  silent: 'None',
} as const satisfies Record<LogLevel, EffectLogLevel.LogLevel>;

function isFields(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Error)
  );
}

export function writingTo(target: Logger) {
  return EffectLogger.make<unknown, void>(
    ({ message, logLevel, cause, fiber }) => {
      const parts = Array.isArray(message) ? message : [message];
      const text = parts
        .filter((part) => !isFields(part) && !(part instanceof Error))
        .map(String)
        .join(' ');
      const fields: Record<string, unknown> = {
        ...fiber.getRef(References.CurrentLogAnnotations),
      };
      for (const part of parts) {
        if (part instanceof Error) fields['err'] = part;
        else if (isFields(part)) Object.assign(fields, part);
      }
      if (cause.reasons.length > 0) fields['err'] = Cause.squash(cause);
      target[PINO_LEVEL[logLevel]](text, fields);
    },
  );
}

export const PinoLoggerLayer = Layer.mergeAll(
  EffectLogger.layer([writingTo(log)]),
  Layer.succeed(
    References.MinimumLogLevel,
    EFFECT_MINIMUM_LEVEL[readLoggerOptions().level],
  ),
);
