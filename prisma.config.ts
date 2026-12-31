// Prisma 6.19.3 discovers this file for both the default CLI and --schema.
// Keep migrations beside schema.prisma, including selectively staged copies.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'dotenv';
import { assertSchemaDirectory } from './prisma/schema-files.js';

const root = dirname(fileURLToPath(import.meta.url));
const schema = join(root, 'prisma');
const load = createRequire(import.meta.url);
const lock = load('./package-lock.json');
for (const name of ['prisma', '@prisma/client', '@prisma/engines']) {
  const version = lock.packages[`node_modules/${name}`].version;
  if (version !== '6.19.3' || load(`${name}/package.json`).version !== version) {
    throw new Error('Prisma toolchain differs from the reviewed lock');
  }
}
assertSchemaDirectory(schema);
let selected = schema;
for (const [i, arg] of process.argv.entries()) {
  const flag = /^--(schema|(?:from|to)-schema-(?:datamodel|datasource))(?:=(.*))?$/.exec(arg);
  if (!flag) continue;
  const target = flag[2] ?? process.argv[i + 1];
  if (!target) throw new Error('Missing schema directory');
  const directory = resolve(target);
  assertSchemaDirectory(directory);
  if (flag[1] === 'schema') selected = directory;
}

// Config discovery disables Prisma's implicit dotenv lookup. An explicit
// datasource always wins. Isolated harnesses never consult checkout dotenv.
if (process.env.DATABASE_URL === undefined) {
  const read = (path: string) => existsSync(path) ? parse(readFileSync(path)) : {};
  const project = read(join(root, '.env'));
  const local = read(join(selected, '.env'));
  // Only expand braced references reachable from the datasource. Project
  // values are resolved before the second file can supply missing names.
  function expand(key: string, seen: string[] = [], includeLocal = true): string {
    if (seen.includes(key)) throw new Error('Circular datasource reference');
    const rootValue = process.env[key] ?? (Object.hasOwn(project, key) ? project[key] : undefined);
    const useLocal = includeLocal && rootValue === undefined;
    const value = useLocal && Object.hasOwn(local, key) ? local[key] : rootValue;
    return (value ?? '').replace(/(\\?)\$\{([a-zA-Z0-9_]+)\}/g,
      (literal, escape, name) => escape ? literal.slice(1) : expand(name, [...seen, key], useLocal));
  }
  if (project.DATABASE_URL !== undefined || local.DATABASE_URL !== undefined) {
    const url = expand('DATABASE_URL');
    // The pinned CLI rejects equality with the second raw value, but keeps
    // the project value on a different one. See the paired CLI tests.
    if (project.DATABASE_URL !== undefined && url === local.DATABASE_URL) {
      throw new Error('Duplicate datasource in project and Prisma dotenv files');
    }
    process.env.DATABASE_URL = url;
  }
}

export default { schema };
