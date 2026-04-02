import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

/**
 * Archive the current universe.json to a dated snapshot file.
 * Creates the snapshots directory adjacent to the source file if it does not exist.
 * Returns the path to the created snapshot.
 */
export async function archiveSnapshot(universePath: string): Promise<string> {
  const dir = path.dirname(universePath);
  const snapshotsDir = path.join(dir, 'universe-snapshots');

  await mkdir(snapshotsDir, { recursive: true });

  const today = new Date().toISOString().slice(0, 10);
  const snapshotName = `universe-${today}.json`;
  const snapshotPath = path.join(snapshotsDir, snapshotName);

  await copyFile(universePath, snapshotPath);

  return snapshotPath;
}
