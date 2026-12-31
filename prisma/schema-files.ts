import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Ordered, contiguous declarations from the last single-file model. A model
// change must review these pins along with its migration and parity tests.
const parts = {
  'schema.prisma': '43dc8db552a9c194d5d62c2b746aa9b4e126f1876c88d472a179dd0931a4f3ad',
  'sessions.prisma': '0c92e0abfae735b394a4f077a1bb8989f7e26b8e7bc2d04371250a26f7eec207',
};
export const schemaFiles = Object.freeze(Object.keys(parts));

export function assertSchemaDirectory(directory: string): void {
  // Prisma recursively discovers schema files. Reject additional inputs,
  // including nested ones, before generation or a migration command.
  const pending = [directory];
  while (pending.length) {
    const dir = pending.pop()!;
    if (!lstatSync(dir).isDirectory()) throw new Error('Expected a Prisma schema directory');
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw new Error('Unexpected link in Prisma directory');
      if (/\.prisma$/i.test(entry.name) &&
          (dir !== directory || !entry.isFile() || !schemaFiles.includes(entry.name))) {
        throw new Error('Unexpected Prisma schema input');
      }
      if (entry.isDirectory()) pending.push(join(dir, entry.name));
    }
  }
  for (const [file, digest] of Object.entries(parts)) {
    const path = join(directory, file);
    if (!lstatSync(path).isFile() || createHash('sha256').update(readFileSync(path)).digest('hex') !== digest) {
      throw new Error(`Prisma schema differs from the reviewed input: ${file}`);
    }
  }
}
