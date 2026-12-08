import { pino } from 'pino';
import type { LogFn } from 'pino';
import { PinoPretty } from 'pino-pretty';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

export type LogFields = Readonly<Record<string, unknown>>;

export type Logger = {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  with(fields: LogFields): Logger;
};

export type LoggerOptions = {
  readonly level?: LogLevel;
  readonly format?: 'json' | 'pretty';
  readonly write?: (chunk: string) => void;
};

const LEVELS: readonly LogLevel[] = [
  'debug',
  'info',
  'warn',
  'error',
  'silent',
];

function messageOrTag(serialized: pino.SerializedError): string {
  const tag: unknown = serialized['_tag'];
  if (serialized.message !== '' || typeof tag !== 'string')
    return serialized.message;
  return tag;
}

function serializeError(value: unknown): unknown {
  if (!(value instanceof Error)) return value;
  const serialized = pino.stdSerializers.errWithCause(value);
  return { ...serialized, message: messageOrTag(serialized) };
}

type WriteLevel = 'debug' | 'info' | 'warn' | 'error';

type PinoLike = { readonly [Level in WriteLevel]: LogFn } & {
  readonly child: (bindings: LogFields) => PinoLike;
};

function wrap(logger: PinoLike): Logger {
  const write =
    (level: WriteLevel) =>
    (message: string, fields?: LogFields): void => {
      if (fields === undefined) logger[level](message);
      else logger[level](fields, message);
    };
  return {
    debug: write('debug'),
    info: write('info'),
    warn: write('warn'),
    error: write('error'),
    with: (fields) => wrap(logger.child(fields)),
  };
}

let readContext: () => LogFields = () => ({});

export function configureLogContext(context: () => LogFields): void {
  readContext = context;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const common = {
    level: options.level ?? 'info',
    serializers: { err: serializeError },
    mixin: () => readContext(),
  };

  if (options.format === 'pretty') {
    const pretty = PinoPretty({
      colorize: true,
      sync: true,
      translateTime: 'SYS:HH:MM:ss.l',
      ignore: 'pid,hostname',
    });
    return wrap(pino(common, pretty));
  }

  const json = pino(
    {
      ...common,
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
    },
    options.write === undefined ? undefined : { write: options.write },
  );
  return wrap(json);
}

function parseLevel(value: string | undefined): LogLevel | undefined {
  return LEVELS.find((level) => level === value);
}

export function readLoggerOptions(
  env: Readonly<NodeJS.ProcessEnv> = process.env,
): LoggerOptions & { readonly level: LogLevel } {
  const level = parseLevel(env['LOG_LEVEL']) ?? 'info';
  const explicitFormat = env['LOG_FORMAT'];
  const format =
    explicitFormat === 'json' || explicitFormat === 'pretty'
      ? explicitFormat
      : env['NODE_ENV'] === 'production'
        ? 'json'
        : 'pretty';
  return { level, format };
}

export const log: Logger = createLogger(readLoggerOptions());
