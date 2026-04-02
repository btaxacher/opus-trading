import { readFile } from 'node:fs/promises';
import writeFileAtomic from 'write-file-atomic';
import type { ZodSchema } from 'zod';

export async function readJsonFile<T>(
  filePath: string,
  schema: ZodSchema<T>,
): Promise<T> {
  const raw = await readFile(filePath, 'utf-8');
  const parsed: unknown = JSON.parse(raw);
  return schema.parse(parsed);
}

export async function writeJsonFile(
  filePath: string,
  data: unknown,
): Promise<void> {
  const content = JSON.stringify(data, null, 2);
  await writeFileAtomic(filePath, content);
}
