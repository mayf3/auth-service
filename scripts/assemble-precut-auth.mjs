// Build only the reviewed overlay. Default is read-only. --target accepts a
// disposable clean checkout of the pinned release, never the running service.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const old = 'c21823e18058aa590244c21c2e06c727dd0216d6';
const base = '7e2c33d1893aad3545988aebfa9fbbcfdbc4acc6';
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
const snapshot = (ref, path) => git(root, 'show', ref + ':' + path);
const legacy = path => snapshot(old, path);
const patched = new Map();
const signature = value => createHash('sha256').update(value).digest('hex');
function change(path, pairs) {
  let text = legacy(path);
  for (const [before, after] of pairs) {
    assert.equal(text.split(before).length, 2, 'ambiguous input: ' + path);
    text = text.replace(before, after);
  }
  patched.set(path, text);
}
const imported = file => readFileSync(join(root, file), 'utf8').split('\n').find(l => l.includes('machine-quota.js'));
const router = 'src/routes/oauth.ts';
const server = 'src/server.ts';
change(server, [
  ["import 'dotenv/config';", "import 'dotenv/config';\n" + imported(server)],
  ['console.warn(`[CORS] Rejected origin: ${origin}`);', "console.warn('[CORS] Rejected origin');"],
  ['app.use(express.urlencoded({ extended: false }));',
    'app.use(machineIngressInstalled() ? express.urlencoded({ extended: false, verify: inspectMachineForm }) : express.urlencoded({ extended: false }));\napp.use(failedTokenParsing);'],
  ['const globalLimiter = rateLimit({', 'const globalLimiter = machineGlobal(rateLimit({'],
  ["// Don't rate-limit health checks\n});", "// Don't rate-limit health checks\n}));"],
  ["app.use('/oauth', oauthRouter);", "app.use('/oauth', oauthRouter);\napp.use(failedMachineQuota);"],
]);
change(router, [
  ["router.post('/token', tokenLimiter,", "router.post('/token', machineToken(tokenLimiter),"],
  ["      const result = env.AUTH_CONTRACT_MODE === 'v1'\n        ? await doIssueV1DirectToken(tokenParams)",
    "      bindMachineQuota(req, tokenParams);\n      const result = env.AUTH_CONTRACT_MODE === 'v1'\n        ? await doIssueV1DirectToken(tokenParams)"],
  ['        : await issueToken(tokenParams);', '        : await issueToken(tokenParams);\n      completeMachineQuota(req);'],
]);
patched.set(router, imported(router) + '\n' + patched.get(router));
for (const [path, needle, client] of [
  ['src/lib/oauth/v1/direct.ts', '    const signed = signV1DirectMachineToken(authorized);', 'authorized'],
  ['src/lib/oauth/token-issuance.ts', '  const DEFAULT_TTL = 600;', 'client'],
]) {
  change(path, [[needle, needle.match(/^ +/)[0] + 'chargeMachine(params, ' + client + '.clientId);\n' + needle]]);
  patched.set(path, imported(path) + '\n' + patched.get(path));
}
const additions = [
  'src/lib/oauth/machine-quota.ts',
  'src/lib/oauth/v1/work-item-login.ts',
  'src/lib/oauth/v1/work-item-client.ts',
  'src/lib/oauth/v1/work-item-evidence.ts',
  'src/lib/oauth/v1/work-item-flow.ts',
  'src/routes/work-item.ts',
  'src/routes/work-item-login.ts',
  'src/cli/work-item-client.ts',
  'prisma/migrations/20261230000100_work_item_confirmation/migration.sql',
];
for (const path of additions) patched.set(path, readFileSync(join(root, path), 'utf8'));

// The old release accepts only this reviewed package for the dedicated
// pairing. It cannot select a different version at runtime.
const client = 'src/lib/oauth/v1/work-item-client.ts';
const pin = "getV1RuntimeSnapshot().contractVersion === '1.18.0'";
assert.equal(patched.get(client).split(pin).length, 2);
const bundle = 'contract-bundles/minimal-auth-v1';
const sourceHash = createHash('sha256');
for (const name of git(root, 'ls-tree', '-r', '--name-only', old + ':' + bundle).trim().split('\n').sort()) {
  sourceHash.update(name).update('\0').update(execFileSync('git', ['show', old + ':' + bundle + '/' + name], { cwd: root })).update('\0');
}
const sourceDigest = sourceHash.digest('hex');
assert.equal(sourceDigest, 'b499ac82cfecc34ed181161f1e642c0497f3f780b8c4e7b91af307a55ffb6a80');
const manifest = JSON.parse(legacy(bundle + '/contract-manifest.json'));
const registry = JSON.parse(legacy(bundle + '/audience-registry.json'));
const payload = { formatVersion: 1, contractVersion: manifest.contract_version,
  reviewedSourceGitCommit: manifest.lifecycle.contract_bundle_freeze.reviewed_source_git_commit,
  sourceBundleDigest: sourceDigest, manifest, audienceRegistry: registry };
const runtimeDigest = signature(JSON.stringify(payload));
assert.equal(runtimeDigest, '131105f186688f6020aa3bae56f551ca1762b2a2cd31c29d07e97e7a4244e212');
const recipient = r => r.audiences.filter(a => a.scope_namespace === 'workflow').map(a => a.audience_id);
assert.deepEqual(recipient(registry), recipient(JSON.parse(snapshot(base, bundle + '/audience-registry.json'))));
assert.equal(manifest.exact_issuer, JSON.parse(snapshot(base, bundle + '/contract-manifest.json')).exact_issuer);
patched.set(client, patched.get(client).replace(pin,
  "getV1RuntimeSnapshot().contractVersion === '1.12.0'\n"
  + "    && getV1RuntimeSnapshot().sourceBundleDigest === '" + sourceDigest + "'\n"
  + "    && hash(JSON.stringify(getV1RuntimeSnapshot())) === '" + runtimeDigest + "'"));

// Type-check the exact mounted release in memory. Keep every previously
// deployed route and dependency path, even if absent on the default branch.
const files = git(root, 'ls-tree', '-r', '--name-only', old, 'src').trim().split('\n');
const sources = new Map(files.map(path => [resolve(root, path), legacy(path)]));
for (const [path, text] of patched) if (path.endsWith('.ts')) sources.set(resolve(root, path), text);
const options = ts.convertCompilerOptionsFromJson(JSON.parse(legacy('tsconfig.json')).compilerOptions, root).options;
const host = ts.createCompilerHost(options);
const disk = host.readFile;
const local = path => resolve(path).startsWith(join(root, 'src') + '/');
host.readFile = path => local(path) ? sources.get(resolve(path)) : disk(path);
host.fileExists = path => local(path) ? sources.has(resolve(path)) : ts.sys.fileExists(path);
const program = ts.createProgram([...sources.keys()], options, host);
const errors = ts.getPreEmitDiagnostics(program);
if (errors.length) throw Error(ts.formatDiagnostics(errors, host));
const head = git(root, 'rev-parse', 'HEAD').trim();
git(root, 'merge-base', '--is-ancestor', base, head);
const [mode, destination, extra] = process.argv.slice(2);
if (mode) {
  assert(mode === '--target' && destination && !extra);
  const target = realpathSync(destination);
  assert(target !== root && git(target, 'rev-parse', 'HEAD').trim() === old);
  for (const cwd of [target, root]) assert.equal(git(cwd, 'status', '--porcelain').trim(), '');
  for (const [path] of patched) {
    const out = join(target, path);
    let parent = dirname(out);
    while (!existsSync(parent)) parent = dirname(parent);
    assert.equal(realpathSync(parent), parent);
    if (additions.includes(path)) assert(!existsSync(out));
    else assert(realpathSync(out) === out && readFileSync(out, 'utf8') === legacy(path));
  }
  for (const [path, content] of patched) {
    const out = join(target, path);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, content, { flag: additions.includes(path) ? 'wx' : 'w' });
    assert.equal(readFileSync(out, 'utf8'), content);
  }
}
console.log(JSON.stringify({ source: head, baseline: old, typechecked: sources.size,
  written: Boolean(mode), changes: Object.fromEntries([...patched].map(([k,v]) => [k,signature(v)])) }));
