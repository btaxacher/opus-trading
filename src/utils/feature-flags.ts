import type { Config } from '../config/schema.js';

export function isFeatureEnabled(config: Config, flag: string): boolean {
  return config.featureFlags?.[flag] ?? false;
}

export function listEnabledFlags(config: Config): string[] {
  const flags = config.featureFlags ?? {};
  return Object.entries(flags)
    .filter(([, enabled]) => enabled)
    .map(([name]) => name);
}
