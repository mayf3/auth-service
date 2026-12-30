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
  ['app.use(express.urlencoded({ extended: false }));',
    'app.use(machineIngressInstalled() ? express.urlencoded({ extended: false, verify: inspectMachineForm }) : express.urlencoded({ extended: false }));'],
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
];
for (const path of additions) patched.set(path, readFileSync(join(root, path), 'utf8'));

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
