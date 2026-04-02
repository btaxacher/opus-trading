import { resolve } from 'node:path';
import { readJsonFile } from '../utils/fs.js';
import { UniverseFileSchema } from './types.js';
import type { UniverseFile, FilteredUniverse } from './types.js';

const MIN_MARKET_CAP_BLN = 5;
const MIN_AVG_VOLUME = 500_000;

export async function loadUniverse(): Promise<UniverseFile> {
  const filePath = resolve('data/universe.json');
  return readJsonFile(filePath, UniverseFileSchema);
}

export function filterUniverse(data: UniverseFile): FilteredUniverse {
  const filtered = data.stocks.filter(
    (stock) =>
      stock.marketCapBln >= MIN_MARKET_CAP_BLN &&
      stock.avgVolume >= MIN_AVG_VOLUME,
  );

  return Object.freeze({
    stocks: filtered,
    wildcards: data.wildcards,
    totalCount: filtered.length + data.wildcards.length,
  });
}
