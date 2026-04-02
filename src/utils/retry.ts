import { createLogger } from './logger.js';

const logger = createLogger('retry');

export interface RetryOptions {
  readonly retries?: number;
  readonly delayMs?: number;
  readonly label?: string;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const { retries = 1, delayMs = 2000, label = 'operation' } = options;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error: unknown) {
      lastError = error;
      if (attempt < retries) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.warn({ attempt: attempt + 1, retries, label, error: msg }, `${label} failed, retrying in ${delayMs}ms`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  throw lastError;
}
