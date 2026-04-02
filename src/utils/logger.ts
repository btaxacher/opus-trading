import pino from 'pino';

const rootLogger = pino(
  {
    level: process.env.LOG_LEVEL || 'info',
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: ['config.api.fmpApiKey', 'config.api.finnhubApiKey'],
  },
  pino.destination(2),
);

export function createLogger(module: string): pino.Logger {
  return rootLogger.child({ module });
}
