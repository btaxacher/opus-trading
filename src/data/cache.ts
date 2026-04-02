import { readFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import writeFileAtomic from 'write-file-atomic';

export const TTL = {
  PRICES: 15 * 60 * 1000,
  FUNDAMENTALS: 24 * 60 * 60 * 1000,
  NEWS: 60 * 60 * 1000,
  PERMANENT: Number.MAX_SAFE_INTEGER,
} as const;

export interface CacheEntry<T> {
  readonly data: T;
  readonly cachedAt: number;
  readonly ttlMs: number;
}

function cacheFilePath(cacheDir: string, key: string): string {
  return path.join(cacheDir, `${key}.json`);
}

async function readCacheEntry<T>(filePath: string): Promise<CacheEntry<T> | null> {
  try {
    const raw = await readFile(filePath, 'utf-8');
    return JSON.parse(raw) as CacheEntry<T>;
  } catch {
    return null;
  }
}

function isFresh<T>(entry: CacheEntry<T>): boolean {
  return Date.now() - entry.cachedAt < entry.ttlMs;
}

export async function getCached<T>(
  cacheDir: string,
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
): Promise<T> {
  const filePath = cacheFilePath(cacheDir, key);
  const existing = await readCacheEntry<T>(filePath);

  if (existing !== null && isFresh(existing)) {
    return existing.data;
  }

  const data = await fetcher();
  const entry: CacheEntry<T> = { data, cachedAt: Date.now(), ttlMs };

  await mkdir(cacheDir, { recursive: true });
  await writeFileAtomic(filePath, JSON.stringify(entry, null, 2));

  return data;
}

export async function clearCache(cacheDir: string, key: string): Promise<void> {
  const filePath = cacheFilePath(cacheDir, key);
  try {
    await rm(filePath);
  } catch {
    // File doesn't exist — nothing to clear
  }
}
