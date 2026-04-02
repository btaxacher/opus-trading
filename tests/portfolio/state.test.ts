import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPortfolio, writePortfolio, initPortfolio } from '../../src/portfolio/state.js';
import type { PortfolioState } from '../../src/portfolio/types.js';

describe('Portfolio State', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'portfolio-test-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  const validState: PortfolioState = {
    cash: 20000,
    positions: [],
    lastUpdated: '2026-03-14T12:00:00.000Z',
  };

  const stateWithPositions: PortfolioState = {
    cash: 15000,
    positions: [
      {
        ticker: 'AAPL',
        shares: 10,
        avgCost: 150,
        sector: 'Technology',
        entryDate: '2026-03-01T00:00:00.000Z',
      },
    ],
    lastUpdated: '2026-03-14T12:00:00.000Z',
  };

  describe('writePortfolio + readPortfolio round-trip', () => {
    it('should write and read back equivalent state', async () => {
      const path = join(tempDir, 'portfolio.json');
      await writePortfolio(path, validState);
      const result = await readPortfolio(path);
      expect(result).toEqual(validState);
    });

    it('should write and read state with positions', async () => {
      const path = join(tempDir, 'portfolio.json');
      await writePortfolio(path, stateWithPositions);
      const result = await readPortfolio(path);
      expect(result).toEqual(stateWithPositions);
    });
  });

  describe('readPortfolio', () => {
    it('should return a frozen (immutable) object', async () => {
      const path = join(tempDir, 'portfolio.json');
      await writePortfolio(path, validState);
      const result = await readPortfolio(path);
      expect(() => {
        (result as { cash: number }).cash = 999;
      }).toThrow();
    });

    it('should throw on invalid JSON file', async () => {
      const path = join(tempDir, 'portfolio.json');
      const { writeFile } = await import('node:fs/promises');
      await writeFile(path, '{ invalid json }');
      await expect(readPortfolio(path)).rejects.toThrow();
    });

    it('should throw if file does not exist', async () => {
      const path = join(tempDir, 'nonexistent.json');
      await expect(readPortfolio(path)).rejects.toThrow();
    });
  });

  describe('writePortfolio validation', () => {
    it('should reject negative cash', async () => {
      const path = join(tempDir, 'portfolio.json');
      const invalidState = { ...validState, cash: -100 };
      await expect(writePortfolio(path, invalidState as PortfolioState)).rejects.toThrow();
    });

    it('should reject missing fields', async () => {
      const path = join(tempDir, 'portfolio.json');
      const incomplete = { cash: 1000 } as PortfolioState;
      await expect(writePortfolio(path, incomplete)).rejects.toThrow();
    });

    it('should reject position with negative shares', async () => {
      const path = join(tempDir, 'portfolio.json');
      const badState: PortfolioState = {
        ...validState,
        positions: [
          {
            ticker: 'AAPL',
            shares: -5,
            avgCost: 150,
            sector: 'Tech',
            entryDate: '2026-03-01T00:00:00.000Z',
          },
        ],
      };
      await expect(writePortfolio(path, badState as PortfolioState)).rejects.toThrow();
    });
  });

  describe('initPortfolio', () => {
    it('should create initial portfolio file when none exists', async () => {
      const path = join(tempDir, 'portfolio.json');
      const result = await initPortfolio(path, 20000);
      expect(result.cash).toBe(20000);
      expect(result.positions).toEqual([]);
      // File should exist on disk
      const raw = await readFile(path, 'utf-8');
      expect(JSON.parse(raw).cash).toBe(20000);
    });

    it('should NOT overwrite existing portfolio file', async () => {
      const path = join(tempDir, 'portfolio.json');
      await writePortfolio(path, stateWithPositions);
      const result = await initPortfolio(path, 20000);
      // Should return existing state, not overwrite
      expect(result.cash).toBe(15000);
      expect(result.positions).toHaveLength(1);
    });
  });
});
