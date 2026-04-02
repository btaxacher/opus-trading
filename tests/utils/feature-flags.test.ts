import { describe, it, expect } from 'vitest';
import { isFeatureEnabled, listEnabledFlags } from '../../src/utils/feature-flags.js';
import type { Config } from '../../src/config/schema.js';
import { ConfigSchema } from '../../src/config/schema.js';

function makeConfig(flags?: Record<string, boolean>): Config {
  return ConfigSchema.parse(flags ? { featureFlags: flags } : {});
}

describe('isFeatureEnabled', () => {
  it('returns true when flag is explicitly enabled', () => {
    const config = makeConfig({ v2_sentiment_nlp: true });
    expect(isFeatureEnabled(config, 'v2_sentiment_nlp')).toBe(true);
  });

  it('returns false when flag is explicitly disabled', () => {
    const config = makeConfig({ v2_sentiment_nlp: false });
    expect(isFeatureEnabled(config, 'v2_sentiment_nlp')).toBe(false);
  });

  it('returns false for missing flag (not in config)', () => {
    const config = makeConfig({ v2_sentiment_nlp: true });
    expect(isFeatureEnabled(config, 'missing_flag')).toBe(false);
  });

  it('returns false when config has no featureFlags key', () => {
    const config = ConfigSchema.parse({});
    expect(isFeatureEnabled(config, 'any')).toBe(false);
  });

  it('returns false for empty featureFlags object', () => {
    const config = makeConfig({});
    expect(isFeatureEnabled(config, 'v2_test')).toBe(false);
  });
});

describe('listEnabledFlags', () => {
  it('returns array of enabled flag names', () => {
    const config = makeConfig({
      v2_sentiment_nlp: true,
      v2_portfolio_sim: false,
      v2_walk_forward: true,
    });
    const enabled = listEnabledFlags(config);
    expect(enabled).toContain('v2_sentiment_nlp');
    expect(enabled).toContain('v2_walk_forward');
    expect(enabled).not.toContain('v2_portfolio_sim');
    expect(enabled).toHaveLength(2);
  });

  it('returns empty array when no flags enabled', () => {
    const config = makeConfig({ v2_a: false, v2_b: false });
    expect(listEnabledFlags(config)).toEqual([]);
  });

  it('returns empty array when no featureFlags key', () => {
    const config = ConfigSchema.parse({});
    expect(listEnabledFlags(config)).toEqual([]);
  });
});
