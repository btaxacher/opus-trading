import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { getCached, clearCache, TTL, type CacheEntry } from '../../src/data/cache.js';

describe('cache', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = path.join(os.tmpdir(), `cache-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await mkdir(tmpDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  describe('TTL constants', () => {
    it('should define PRICES TTL as 15 minutes', () => {
      expect(TTL.PRICES).toBe(15 * 60 * 1000);
    });

    it('should define FUNDAMENTALS TTL as 24 hours', () => {
      expect(TTL.FUNDAMENTALS).toBe(24 * 60 * 60 * 1000);
    });

    it('should define NEWS TTL as 1 hour', () => {
      expect(TTL.NEWS).toBe(60 * 60 * 1000);
    });
  });

  describe('getCached', () => {
    it('should call fetcher and cache result when cache file does not exist', async () => {
      const fetcher = vi.fn().mockResolvedValue({ price: 100 });

      const result = await getCached(tmpDir, 'quote-AAPL', TTL.PRICES, fetcher);

      expect(fetcher).toHaveBeenCalledOnce();
      expect(result).toEqual({ price: 100 });

      // Verify cache file was written
      const raw = await readFile(path.join(tmpDir, 'quote-AAPL.json'), 'utf-8');
      const entry: CacheEntry<unknown> = JSON.parse(raw);
      expect(entry.data).toEqual({ price: 100 });
      expect(entry.ttlMs).toBe(TTL.PRICES);
      expect(typeof entry.cachedAt).toBe('number');
    });

    it('should return cached data when cache file exists and is within TTL', async () => {
      const fetcher = vi.fn().mockResolvedValue({ price: 200 });

      // First call caches
      await getCached(tmpDir, 'quote-MSFT', TTL.PRICES, fetcher);

      // Second call should use cache
      const result = await getCached(tmpDir, 'quote-MSFT', TTL.PRICES, fetcher);

      expect(fetcher).toHaveBeenCalledOnce();
      expect(result).toEqual({ price: 200 });
    });

    it('should call fetcher and update cache when TTL has expired', async () => {
      const fetcher = vi.fn()
        .mockResolvedValueOnce({ price: 100 })
        .mockResolvedValueOnce({ price: 150 });

      // First call caches
      await getCached(tmpDir, 'chart-GOOG', TTL.PRICES, fetcher);

      // Manually set cachedAt to past to simulate expiry
      const cacheFile = path.join(tmpDir, 'chart-GOOG.json');
      const raw = await readFile(cacheFile, 'utf-8');
      const entry: CacheEntry<unknown> = JSON.parse(raw);
      const expiredEntry: CacheEntry<unknown> = {
        ...entry,
        cachedAt: Date.now() - TTL.PRICES - 1000, // expired 1 second ago
      };
      const { writeFile } = await import('node:fs/promises');
      await writeFile(cacheFile, JSON.stringify(expiredEntry));

      // Should re-fetch
      const result = await getCached(tmpDir, 'chart-GOOG', TTL.PRICES, fetcher);

      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(result).toEqual({ price: 150 });
    });

    it('should create cache directory if it does not exist', async () => {
      const nestedDir = path.join(tmpDir, 'nested', 'cache', 'dir');
      const fetcher = vi.fn().mockResolvedValue({ value: 42 });

      const result = await getCached(nestedDir, 'test-key', TTL.NEWS, fetcher);

      expect(result).toEqual({ value: 42 });
      // Verify file exists in newly created directory
      const raw = await readFile(path.join(nestedDir, 'test-key.json'), 'utf-8');
      expect(JSON.parse(raw)).toHaveProperty('data', { value: 42 });
    });

    it('should use composite cache key to prevent collisions', async () => {
      const fetcherA = vi.fn().mockResolvedValue({ type: 'chart' });
      const fetcherB = vi.fn().mockResolvedValue({ type: 'quote' });

      await getCached(tmpDir, 'chart-AAPL', TTL.PRICES, fetcherA);
      await getCached(tmpDir, 'quote-AAPL', TTL.PRICES, fetcherB);

      const chartRaw = await readFile(path.join(tmpDir, 'chart-AAPL.json'), 'utf-8');
      const quoteRaw = await readFile(path.join(tmpDir, 'quote-AAPL.json'), 'utf-8');

      expect(JSON.parse(chartRaw).data).toEqual({ type: 'chart' });
      expect(JSON.parse(quoteRaw).data).toEqual({ type: 'quote' });
    });
  });

  describe('clearCache', () => {
    it('should remove cache file for given key', async () => {
      const fetcher = vi.fn().mockResolvedValue({ data: 'cached' });
      await getCached(tmpDir, 'temp-key', TTL.PRICES, fetcher);

      await clearCache(tmpDir, 'temp-key');

      // Next call should re-fetch
      const fetcher2 = vi.fn().mockResolvedValue({ data: 'fresh' });
      const result = await getCached(tmpDir, 'temp-key', TTL.PRICES, fetcher2);

      expect(fetcher2).toHaveBeenCalledOnce();
      expect(result).toEqual({ data: 'fresh' });
    });

    it('should not throw when cache file does not exist', async () => {
      await expect(clearCache(tmpDir, 'nonexistent')).resolves.not.toThrow();
    });
  });
});
