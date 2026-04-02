import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, rm, writeFile, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { archiveSnapshot } from '../../src/universe/snapshot.js';

describe('snapshot', () => {
  let tmpDir: string;
  let universePath: string;

  beforeEach(async () => {
    tmpDir = path.join(os.tmpdir(), `snapshot-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await mkdir(tmpDir, { recursive: true });

    // Create a fake universe.json
    universePath = path.join(tmpDir, 'universe.json');
    await writeFile(universePath, JSON.stringify({ lastUpdated: '2026-03-15', stocks: [], wildcards: [] }));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  describe('archiveSnapshot', () => {
    it('should copy universe.json to data/universe-snapshots/ with date suffix', async () => {
      const snapshotPath = await archiveSnapshot(universePath);

      expect(snapshotPath).toMatch(/universe-\d{4}-\d{2}-\d{2}\.json$/);

      const snapshotContent = await readFile(snapshotPath, 'utf-8');
      const originalContent = await readFile(universePath, 'utf-8');
      expect(snapshotContent).toBe(originalContent);
    });

    it('should create the snapshots directory if it does not exist', async () => {
      const snapshotPath = await archiveSnapshot(universePath);

      const snapshotDir = path.dirname(snapshotPath);
      const dirEntries = await readdir(snapshotDir);
      expect(dirEntries.length).toBeGreaterThan(0);
    });

    it('should return the path to the snapshot file', async () => {
      const snapshotPath = await archiveSnapshot(universePath);

      expect(typeof snapshotPath).toBe('string');
      expect(snapshotPath.endsWith('.json')).toBe(true);
    });
  });
});
