import { z } from 'zod';
import { getCached, TTL } from './cache.js';
import type { Config } from '../config/schema.js';

// -- Zod Schemas --

export const FinnhubNewsSchema = z.object({
  category: z.string(),
  datetime: z.number(),
  headline: z.string(),
  id: z.number(),
  image: z.string(),
  related: z.string(),
  source: z.string(),
  summary: z.string(),
  url: z.string(),
});

export const FinnhubNewsArraySchema = z.array(FinnhubNewsSchema);

export type FinnhubNews = z.infer<typeof FinnhubNewsSchema>;

// -- Helpers --

function requireApiKey(config: Config): string {
  const key = config.api.finnhubApiKey;
  if (!key) {
    throw new Error('FINNHUB_API_KEY not configured');
  }
  return key;
}

function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// -- Fetch Functions --

export async function fetchCompanyNews(
  ticker: string,
  config: Config,
): Promise<readonly FinnhubNews[]> {
  const cacheDir = config.paths.cache;
  const cacheKey = `finnhub-news-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.NEWS, async () => {
    const apiKey = requireApiKey(config);

    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - 7);

    const url = `https://finnhub.io/api/v1/company-news?symbol=${ticker}&from=${formatDate(from)}&to=${formatDate(to)}&token=${apiKey}`;

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Finnhub API error: ${res.status}`);
    }

    const raw = await res.json();
    return FinnhubNewsArraySchema.parse(raw);
  });
}
