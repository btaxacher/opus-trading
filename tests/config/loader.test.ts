import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { writeFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { ZodError } from 'zod';
import { loadConfig } from '../../src/config/loader.js';

const TEST_DIR = path.join(process.cwd(), 'tests', 'config', 'tmp');

beforeEach(async () => {
  await mkdir(TEST_DIR, { recursive: true });
});

afterEach(async () => {
  await rm(TEST_DIR, { recursive: true, force: true });
});

describe('loadConfig', () => {
  it('reads and validates a valid config file', async () => {
    const configPath = path.join(TEST_DIR, 'valid-config.json');
    await writeFile(
      configPath,
      JSON.stringify({
        riskLimits: { maxPositionPct: 15 },
        scoringWeights: { fundamental: 0.4 },
      }),
    );

    const config = await loadConfig(configPath);
    expect(config.riskLimits.maxPositionPct).toBe(15);
    expect(config.riskLimits.maxSectorPct).toBe(30); // default
    expect(config.scoringWeights.fundamental).toBe(0.4);
    expect(config.scoringWeights.technical).toBe(0.35); // default
    expect(config.paths.portfolio).toBe('state/portfolio.json'); // default
  });

  it('throws clear error if config file is missing', async () => {
    const missingPath = path.join(TEST_DIR, 'nonexistent.json');

    await expect(loadConfig(missingPath)).rejects.toThrow(
      /Config file not found/,
    );
  });

  it('throws ZodError if config has invalid values', async () => {
    const configPath = path.join(TEST_DIR, 'invalid-config.json');
    await writeFile(
      configPath,
      JSON.stringify({
        riskLimits: { maxPositionPct: 'not-a-number' },
      }),
    );

    await expect(loadConfig(configPath)).rejects.toThrow(ZodError);
  });

  it('accepts partial config and fills defaults', async () => {
    const configPath = path.join(TEST_DIR, 'partial-config.json');
    await writeFile(configPath, JSON.stringify({}));

    const config = await loadConfig(configPath);
    expect(config.riskLimits.maxPositionPct).toBe(10);
    expect(config.riskLimits.maxSectorPct).toBe(30);
    expect(config.riskLimits.maxRiskPerTradePct).toBe(2);
    expect(config.scoringWeights.fundamental).toBe(0.3);
    expect(config.api.cacheTtl.pricesMs).toBe(900000);
    expect(config.paths.portfolio).toBe('state/portfolio.json');
  });

  it('uses default path when no argument provided', async () => {
    // This test verifies the default parameter behavior
    // Since config.json exists at project root, it should load successfully
    const config = await loadConfig();
    expect(config.riskLimits.maxPositionPct).toBe(15);
  });
});
