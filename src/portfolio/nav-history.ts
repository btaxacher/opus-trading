import { z } from 'zod';
import { NAVSnapshotSchema, type NAVSnapshot } from './types.js';
import { writeJsonFile } from '../utils/fs.js';
import { readFile } from 'node:fs/promises';

const NAVHistorySchema = z.array(NAVSnapshotSchema);

export async function readNAVHistory(path: string): Promise<NAVSnapshot[]> {
  try {
    const raw = await readFile(path, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    const history = NAVHistorySchema.parse(parsed);
    return [...history].sort((a, b) => a.date.localeCompare(b.date));
  } catch (error: unknown) {
    // File doesn't exist or is empty -- return empty array
    if (
      error instanceof Error &&
      'code' in error &&
      (error as NodeJS.ErrnoException).code === 'ENOENT'
    ) {
      return [];
    }
    throw error;
  }
}

export async function appendNAVSnapshot(
  path: string,
  snapshot: NAVSnapshot,
): Promise<void> {
  const existing = await readNAVHistory(path);

  // Idempotent: skip if date already exists
  const dateExists = existing.some((entry) => entry.date === snapshot.date);
  if (dateExists) {
    return;
  }

  const updated = [...existing, snapshot];
  await writeJsonFile(path, updated);
}
