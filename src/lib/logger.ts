export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Logger {
  debug(message: string, context?: Record<string, unknown>): void;
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

const isDev = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV);

/**
 * Creates a scoped structured logger for Seamly modules without leaving raw console.log calls.
 */
export function createLogger(scope: string): Logger {
  const format = (level: LogLevel, message: string, context?: Record<string, unknown>) => {
    const payload = context ? { scope, ...context } : { scope };
    if (level === 'error') {
      console.error(`[Seamly:${scope}] ${message}`, payload);
    } else if (level === 'warn') {
      console.warn(`[Seamly:${scope}] ${message}`, payload);
    } else if (isDev && level === 'info') {
      console.info(`[Seamly:${scope}] ${message}`, payload);
    } else if (isDev && level === 'debug') {
      console.debug(`[Seamly:${scope}] ${message}`, payload);
    }
  };

  return {
    debug: (message, context) => format('debug', message, context),
    info: (message, context) => format('info', message, context),
    warn: (message, context) => format('warn', message, context),
    error: (message, context) => format('error', message, context),
  };
}
