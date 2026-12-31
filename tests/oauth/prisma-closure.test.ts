// CTR-ACT-007. Offline only. Neither side reads an installation or needs PG.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync,
  rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { assertSchemaDirectory, schemaFiles } from '../../prisma/schema-files.js';

const base = '0c2dc5a3a65d6d62d5fc3d26602dfe8d8b74f328';
const historical = execFileSync('git', ['show', `${base}:prisma/schema.prisma`]);
const cli = resolve('node_modules/prisma/build/index.js');
const load = createRequire(import.meta.url);
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const synthetic = 'postgresql://invalid.invalid/unused';

function sandbox(t: test.TestContext, single = false) {
  // Keep CLI resolution within the locked dependency tree, with a private
  // generator target for each snapshot. Never overwrite the caller's client.
  const cwd = mkdtempSync(resolve('node_modules', '.auth-schema-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'prisma'));
  for (const file of ['package.json', 'package-lock.json']) copyFileSync(file, join(cwd, file));
  if (single) {
    writeFileSync(join(cwd, 'prisma/schema.prisma'), historical);
  } else {
    for (const file of ['prisma.config.ts', 'prisma/schema-files.ts', ...schemaFiles.map(f => 'prisma/' + f)]) {
      copyFileSync(file, join(cwd, file));
    }
  }
  return cwd;
}

function run(cwd: string, args: string[], expectSuccess = true, explicit = true) {
  // All database-shaped strings are synthetic. Only filesystem commands run.
  const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], {
    cwd, encoding: 'utf8', timeout: 45_000,
    env: {
      HOME: cwd, TMPDIR: cwd, PATH: process.env.PATH, CHECKPOINT_DISABLE: '1',
      PRISMA_HIDE_UPDATE_MESSAGE: '1', PRISMA_GENERATE_SKIP_AUTOINSTALL: '1',
      ...(explicit ? { DATABASE_URL: synthetic } : {}),
    },
  });
  if (expectSuccess) assert.equal(status, 0, stderr);
  else assert.equal(status, 1, 'expected Prisma refusal, not a timeout or process failure');
  return expectSuccess ? stdout : stderr;
}

test('schema shards exactly reconstruct the reviewed input and preserve historical SQL', () => {
  assertSchemaDirectory('prisma');
  assert.deepEqual(Buffer.concat(schemaFiles.map(file => readFileSync(join('prisma', file)))), historical);
  assert.equal(sha(historical), 'c7414655f8c82031ec01f29315be4f7f1ecc9ec35517d2fbdcffbfa2460f3db8');
  execFileSync('git', ['diff', '--exit-code', base, '--', 'prisma/migrations'], { stdio: 'pipe' });
});

test('default and staged directory loading agree, obsolete file selection is rejected', t => {
  const cwd = sandbox(t);
  run(cwd, ['validate']);
  run(cwd, ['validate', '--schema', 'prisma']);
  const staged = join(cwd, 'stage/prisma');
  mkdirSync(staged, { recursive: true });
  for (const file of schemaFiles) copyFileSync(join(cwd, 'prisma', file), join(staged, file));
  run(cwd, ['validate', '--schema', staged]);
  rmSync(join(staged, schemaFiles[1]));
  assert.match(run(cwd, ['validate', '--schema', staged], false), /ENOENT|missing/i);
  for (const file of schemaFiles) {
    assert.match(run(cwd, ['validate', '--schema', 'prisma/' + file], false), /schema directory/);
  }
  assert.match(run(cwd, ['validate', '--schema=prisma/schema.prisma'], false), /schema directory/);
  for (const flag of ['--from-schema-datamodel', '--to-schema-datamodel']) {
    assert.match(run(cwd, ['migrate', 'diff', flag, 'prisma/schema.prisma'], false), /schema directory/);
  }
  for (const flag of ['--from-schema-datasource', '--to-schema-datasource']) {
    // The other side is deliberately absent. No database comparison can run.
    assert.match(run(cwd, ['migrate', 'diff', flag + '=prisma/schema.prisma'], false), /schema directory/);
  }
});

test('additional, duplicate, linked, changed or missing inputs cannot reach Prisma', t => {
  const cwd = sandbox(t);
  const dir = join(cwd, 'prisma');
  const extra = join(dir, 'nested');
  mkdirSync(extra);
  writeFileSync(join(extra, 'extra.prisma'), 'enum Extra {\n  other\n}\n');
  assert.match(run(cwd, ['generate'], false), /Unexpected Prisma schema input/);
  copyFileSync(join(dir, schemaFiles[0]), join(extra, 'extra.prisma'));
  assert.throws(() => assertSchemaDirectory(dir), /Unexpected Prisma schema input/);
  rmSync(extra, { recursive: true });
  const tail = join(dir, schemaFiles[1]);
  renameSync(tail, join(cwd, 'saved'));
  assert.match(run(cwd, ['validate'], false), /ENOENT|missing/i);
  symlinkSync(join(cwd, 'saved'), tail);
  assert.throws(() => assertSchemaDirectory(dir), /Unexpected link/);
  rmSync(tail);
  writeFileSync(tail, readFileSync(join(cwd, 'saved'), 'utf8').replace('human_sessions', 'other_sessions'));
  assert.match(run(cwd, ['validate'], false), /differs from the reviewed input/);
});

test('manual dotenv selection agrees with the historical CLI and isolation ignores checkout files', t => {
  for (const legacy of [true, false]) {
    const cwd = sandbox(t, legacy);
    const root = join(cwd, '.env');
    const schemaEnv = join(cwd, 'prisma/.env');
    function pair(first: string, second: string, success: boolean) {
      writeFileSync(root, 'ROOT_URL=' + synthetic + '\nDATABASE_URL=' + first + '\n');
      writeFileSync(schemaEnv, 'LOCAL_URL=' + synthetic + '\nDATABASE_URL=' + second + '\n');
      run(cwd, ['validate'], success, false);
    }
    writeFileSync(root, 'DATABASE_URL=' + synthetic + '\n');
    run(cwd, ['validate'], true, false);
    rmSync(root);
    writeFileSync(schemaEnv, 'DATABASE_URL=' + synthetic + '\n');
    run(cwd, ['validate'], true, false);
    writeFileSync(schemaEnv, 'DATABASE_URL=not-a-database-url\n');
    run(cwd, ['validate'], false, false);
    run(cwd, ['validate']); // The explicit isolated URL wins on both.
    pair(synthetic, synthetic, false);
    pair(synthetic, 'not-a-database-url', true);
    pair('not-a-database-url', synthetic, false);
    // With two files, the old CLI flags the explicit URL as a duplicate
    // of the second raw value. The isolated path must not read either file.
    run(cwd, ['validate'], !legacy);
    pair('${ROOT_URL}', 'not-a-database-url', true);
    pair('${ROOT_URL}', synthetic, false);
    pair('${LOCAL_URL}', synthetic, false);
    writeFileSync(root, 'ROOT_URL=' + synthetic + '\n');
    writeFileSync(schemaEnv, 'DATABASE_URL=${ROOT_URL}\n');
    run(cwd, ['validate'], true, false);
  }
});

test('migration diff is empty in both directions and from-empty DDL is byte-identical', t => {
  const old = sandbox(t, true);
  const current = sandbox(t);
  const previous = join(old, 'prisma/schema.prisma');
  const next = join(current, 'prisma');
  const sql = (source: string) => run(source === previous ? old : current, [
    'migrate', 'diff', '--from-empty', '--to-schema-datamodel', source, '--script',
  ]);
  const ddl = sql(previous);
  assert.match(ddl, /CREATE TABLE "machine_clients"/);
  assert.match(ddl, /CREATE TABLE "human_sessions"/);
  assert.equal(sql(next), ddl);
  for (const [from, to] of [[previous, next], [next, previous]]) {
    // Only the historical workspace accepts the single-file reference.
    run(old, ['migrate', 'diff', '--from-schema-datamodel', from, '--to-schema-datamodel', to, '--exit-code']);
  }
  t.diagnostic('DDL SHA-256 ' + sha(Buffer.from(ddl)));
});

test('fresh generators expose identical models, type signatures and cross-file projections', async t => {
  const generated = async (cwd: string) => {
    cpSync('node_modules/@prisma/client', join(cwd, 'node_modules/@prisma/client'), { recursive: true });
    run(cwd, ['generate']);
    const output = join(cwd, 'node_modules/.prisma/client');
    const { Prisma, PrismaClient } = load(join(output, 'index.js')) as typeof import('@prisma/client');
    // Capture the client operation before engine execution. Database execution
    // is separately covered by the disposable PostgreSQL migration fixtures.
    const client = new PrismaClient().$extends({
      query: { $allOperations: ({ model, operation, args }) => Promise.resolve({ model, operation, args }) },
    });
    const operation = await client.machinePrincipal.findMany({
      select: { id: true, identityLifecycle: true, clients: { select: { accessGrants: true } } },
    });
    return {
      api: sha(readFileSync(join(output, 'index.d.ts'))),
      schema: sha(readFileSync(join(output, 'schema.prisma'))),
      models: Prisma.dmmf.datamodel, operation,
    };
  };
  const previous = await generated(sandbox(t, true));
  const next = await generated(sandbox(t));
  assert.equal(previous.models.models.length, 28);
  assert.deepEqual(next, previous);
  t.diagnostic('Generated declarations SHA-256 ' + previous.api);
});

test('the identity report retains the SQL revision and covers every reviewed Prisma input', async () => {
  // Projection only. The real invariant queries run in canonical-identity-postgres.
  const { checkCanonicalIdentityConformance } = await import('../../scripts/check-canonical-identity-conformance.js');
  const metadata = { $transaction: async () => ({ invalidLifecycle: '0', brokenEdges: '0' }) };
  const report = await checkCanonicalIdentityConformance(metadata as unknown as import('@prisma/client').PrismaClient);
  const sql = 'prisma/migrations/202609140001_canonical_identity_foundation/migration.sql';
  assert.equal(report.schemaRevision, sha(readFileSync(sql)));
  for (const file of [sql, 'prisma.config.ts', 'prisma/schema-files.ts', ...schemaFiles.map(f => 'prisma/' + f)]) {
    assert.equal(report.sourceDigests[file], sha(readFileSync(file)));
  }
});
