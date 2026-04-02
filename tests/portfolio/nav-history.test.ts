import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  appendNAVSnapshot,
  readNAVHistory,
} from '../../src/portfolio/nav-history.js';
import type { NAVSnapshot } from '../../src/portfolio/types.js';

describe('NAV History', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'nav-history-test-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  const snapshot1: NAVSnapshot = {
    date: '2026-03-13',
    nav: 20000,
    cash: 20000,
    invested: 0,
  };

  const snapshot2: NAVSnapshot = {
    date: '2026-03-14',
    nav: 20250,
    cash: 15000,
    invested: 5250,
  };

  const snapshot3: NAVSnapshot = {
    date: '2026-03-12',
    nav: 19800,
    cash: 19800,
    invested: 0,
  };

  describe('readNAVHistory', () => {
    it('should return empty array if history file does not exist', async () => {
      const path = join(tempDir, 'nav-history.json');
      const result = await readNAVHistory(path);
      expect(result).toEqual([]);
    });

    it('should return sorted array of snapshots', async () => {
      const path = join(tempDir, 'nav-history.json');
      // Append out of order
      await appendNAVSnapshot(path, snapshot1);
      await appendNAVSnapshot(path, snapshot3);
      const result = await readNAVHistory(path);
      // Should be sorted by date ascending
      expect(result[0].date).toBe('2026-03-12');
      expect(result[1].date).toBe('2026-03-13');
    });
  });

  describe('appendNAVSnapshot', () => {
    it('should append to empty history (creates file)', async () => {
      const path = join(tempDir, 'nav-history.json');
      await appendNAVSnapshot(path, snapshot1);
      const result = await readNAVHistory(path);
      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(snapshot1);
    });

    it('should append a new date entry', async () => {
      const path = join(tempDir, 'nav-history.json');
      await appendNAVSnapshot(path, snapshot1);
      await appendNAVSnapshot(path, snapshot2);
      const result = await readNAVHistory(path);
      expect(result).toHaveLength(2);
    });

    it('should be idempotent for same date (no duplicate)', async () => {
      const path = join(tempDir, 'nav-history.json');
      await appendNAVSnapshot(path, snapshot1);
      // Append same date with different values -- should skip
      const updatedSnapshot: NAVSnapshot = {
        ...snapshot1,
        nav: 21000,
      };
      await appendNAVSnapshot(path, updatedSnapshot);
      const result = await readNAVHistory(path);
      expect(result).toHaveLength(1);
      // Should keep original
      expect(result[0].nav).toBe(20000);
    });
  });
});
