import { access } from 'node:fs/promises';
import { PortfolioStateSchema, type PortfolioState } from './types.js';
import { readJsonFile, writeJsonFile } from '../utils/fs.js';

export async function readPortfolio(
  path: string,
): Promise<Readonly<PortfolioState>> {
  const state = await readJsonFile(path, PortfolioStateSchema);
  return Object.freeze(state);
}

export async function writePortfolio(
  path: string,
  state: PortfolioState,
): Promise<void> {
  // Validate before writing (fail fast)
  PortfolioStateSchema.parse(state);
  await writeJsonFile(path, state);
}

export async function initPortfolio(
  path: string,
  startingCash: number,
): Promise<PortfolioState> {
  try {
    await access(path);
    // File exists -- read and return without overwriting
    return await readJsonFile(path, PortfolioStateSchema);
  } catch {
    // File does not exist -- create initial state
    const initial: PortfolioState = {
      cash: startingCash,
      positions: [],
      lastUpdated: new Date().toISOString(),
    };
    await writeJsonFile(path, initial);
    return initial;
  }
}
