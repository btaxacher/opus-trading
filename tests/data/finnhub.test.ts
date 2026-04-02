import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { ConfigSchema, type Config } from '../../src/config/schema.js';

describe('finnhub', () => {
  let tmpDir: string;
  let config: Config;
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    tmpDir = path.join(
      os.tmpdir(),
      `finnhub-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    await mkdir(tmpDir, { recursive: true });

    config = ConfigSchema.parse({
      paths: { cache: tmpDir },
      api: { finnhubApiKey: 'test-finnhub-key' },
    });

    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    await rm(tmpDir, { recursive: true, force: true });
  });

  describe('fetchCompanyNews', () => {
    const mockNews = [
      {
        category: 'company',
        datetime: 1710000000,
        headline: 'Apple beats earnings expectations',
        id: 12345,
        image: 'https://example.com/img.jpg',
        related: 'AAPL',
        source: 'Reuters',
        summary: 'Apple reported strong quarterly results.',
        url: 'https://example.com/article',
      },
    ];

    it('should fetch and validate company news', async () => {
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => mockNews,
      } as Response);

      const { fetchCompanyNews } = await import('../../src/data/finnhub.js');
      const result = await fetchCompanyNews('AAPL', config);

      expect(result).toHaveLength(1);
      expect(result[0].headline).toBe('Apple beats earnings expectations');
      expect(result[0].source).toBe('Reuters');
    });

    it('should throw when API key is missing', async () => {
      const noKeyConfig = ConfigSchema.parse({
        paths: { cache: tmpDir },
      });

      const { fetchCompanyNews } = await import('../../src/data/finnhub.js');

      await expect(fetchCompanyNews('AAPL', noKeyConfig)).rejects.toThrow(
        'FINNHUB_API_KEY not configured',
      );
    });

    it('should throw on HTTP error with status code', async () => {
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({}),
      } as Response);

      const { fetchCompanyNews } = await import('../../src/data/finnhub.js');

      await expect(fetchCompanyNews('AAPL', config)).rejects.toThrow('429');
    });

    it('should use correct date range (7 days back)', async () => {
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => [],
      } as Response);

      const { fetchCompanyNews } = await import('../../src/data/finnhub.js');
      await fetchCompanyNews('AAPL', config);

      const fetchCall = vi.mocked(globalThis.fetch).mock.calls[0];
      const url = fetchCall[0] as string;

      expect(url).toContain('symbol=AAPL');
      expect(url).toContain('token=test-finnhub-key');
      // Verify date format YYYY-MM-DD
      const fromMatch = url.match(/from=(\d{4}-\d{2}-\d{2})/);
      const toMatch = url.match(/to=(\d{4}-\d{2}-\d{2})/);
      expect(fromMatch).not.toBeNull();
      expect(toMatch).not.toBeNull();

      if (fromMatch && toMatch) {
        const from = new Date(fromMatch[1]);
        const to = new Date(toMatch[1]);
        const diffDays = (to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24);
        expect(diffDays).toBeGreaterThanOrEqual(6);
        expect(diffDays).toBeLessThanOrEqual(8);
      }
    });

    it('should reject malformed data via Zod validation', async () => {
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => [{ invalid: 'data' }],
      } as Response);

      const { fetchCompanyNews } = await import('../../src/data/finnhub.js');

      await expect(fetchCompanyNews('AAPL', config)).rejects.toThrow();
    });
  });
});
