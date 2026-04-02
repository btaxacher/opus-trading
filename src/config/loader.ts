import { readFile } from 'node:fs/promises';
import { ConfigSchema, type Config } from './schema.js';

export async function loadConfig(
  configPath = 'config.json',
): Promise<Config> {
  let raw: string;

  try {
    raw = await readFile(configPath, 'utf-8');
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      'code' in error &&
      error.code === 'ENOENT'
    ) {
      throw new Error(
        `Config file not found: ${configPath}. Create config.json with default settings.`,
      );
    }
    throw error;
  }

  const parsed: unknown = JSON.parse(raw);
  return ConfigSchema.parse(parsed);
}
