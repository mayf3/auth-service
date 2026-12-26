import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { once } from 'node:events';
import express from 'express';
import { PrismaClient } from '@prisma/client';
import { generateClientSecret, hashClientSecret } from '../../src/lib/oauth/secret.js';
import { getV1AudienceDefinitions, verifyRuntimeSnapshot } from '../../src/lib/oauth/v1/contract.js';
import { planV1GrantMigration } from '../../src/lib/oauth/v1/grant-migration.js';
import { resource, scope, type Mandate, type Phase } from '../../src/lib/oauth/v1/owner-inquiry.js';
import { pathToFileURL } from 'node:url';
import { startPair } from './owner-inquiry-local-fixture.js';

test('mixed source/runtime and a generic backfill cannot enroll this audience', () => {
  const snapshot = JSON.parse(fs.readFileSync('generated/minimal-auth-v1/runtime-contract.json', 'utf8'));
  verifyRuntimeSnapshot(snapshot);
  for (const mutation of [
    (s: any) => { s.contractVersion = '1.16.0'; },
    (s: any) => { s.audienceRegistry.registry_version = '1.16.0'; },
    (s: any) => { s.audienceRegistry.audiences.pop(); },
    (s: any) => { s.audienceRegistry.audiences.at(-1).registered_scopes.push('conversation.access'); },
    (s: any) => { s.audienceRegistry.audiences.reverse(); },
  ]) {
    const value = structuredClone(snapshot);
    mutation(value.payload);
    value.runtimeDigest = createHash('sha256').update(JSON.stringify(value.payload)).digest('hex');
    assert.throws(() => verifyRuntimeSnapshot(value));
  }
  const plan = planV1GrantMigration(getV1AudienceDefinitions().filter((e) => e.audienceId === resource), [],
    [{ id: randomUUID(), clientId: 'fixture', allowedResources: [resource], allowedScopes: [scope], existingGrants: [] }]);
  assert.equal(plan.issues.length, 2);
  assert.equal(plan.audienceCreates.length + plan.grantCreates.length, 0);
});

test('dedicated migration, receipt, custody, real token route and revocation', { timeout: 180000 }, async (t) => {
  // This operator is pinned to the exact old build. Run its complete ceremony
  // there, then verify this build rejects it before opening any database.
  const runtime = JSON.parse(fs.readFileSync('generated/minimal-auth-v1/runtime-contract.json', 'utf8'));
  if (runtime.payload.contractVersion === '1.18.0') {
    verifyRuntimeSnapshot(runtime);
    const response = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/owner-inquiry-v1.ts', 'readback'], {
      env: { PATH: process.env.PATH, HOME: process.env.HOME, DATABASE_URL: 'not-a-database' }, encoding: 'utf8',
    });
    assert.equal(response.status, 1);
    assert.equal(response.stdout, '');
    assert.deepEqual(JSON.parse(response.stderr), { status: 'stopped', reason: 'BUILD_REFUSED', retry: false });
    return;
  }
  assert.equal(runtime.payload.contractVersion, '1.17.0');
  const dir = fs.realpathSync(fs.mkdtempSync('/tmp/auth-oi-'));
  const data = path.join(dir, 'pg');
  const portProbe = net.createServer().listen(0, '127.0.0.1');
  await once(portProbe, 'listening');
  const port = (portProbe.address() as net.AddressInfo).port;
  portProbe.close();
  await once(portProbe, 'close');
  const recipient = path.join(dir, 'recipient');
  const control = path.join(dir, 'control');
  const destination = path.join(recipient, 'owner-inquiry.client.json');
  const url = 'postgresql://oi_test@127.0.0.1:' + port + '/oi_test?connection_limit=3';
  const env = { LC_ALL: 'C', PATH: process.env.PATH, HOME: process.env.HOME, DATABASE_URL: url,
    OWNER_INQUIRY_CONTROL_DIR: control, OWNER_INQUIRY_PERSONAL_DIR: recipient };
  const originalWarn = console.warn;
  const logs: string[] = [];
  const run = (bin: string, args: string[]) => execFileSync(bin, args, { env, stdio: 'pipe' });
  let server: ReturnType<ReturnType<typeof express>['listen']> | undefined;
  let started = false;
  const db = new PrismaClient({ datasourceUrl: url });
  const target = { principal_id: randomUUID(), machine_client_id: randomUUID(), client_id: 'synthetic-personal' };
  const cli = (cmd: string, expectSuccess = true) => new Promise<any>((resolve, reject) => {
    execFile(process.execPath, ['--import', 'tsx', 'scripts/owner-inquiry-v1.ts', cmd],
      { env, encoding: 'utf8', timeout: 20000 }, (error, out, err) => {
        logs.push(out, err);
        try {
          const value = JSON.parse((error ? err : out).trim());
          assert.equal(!error, expectSuccess, cmd + ' ' + (value.reason ?? value.status ?? 'unknown'));
          if (error) assert.equal(value.retry, false);
          resolve(value);
        } catch (failure) { reject(failure instanceof SyntaxError ? new Error(cmd + ' invalid output') : failure); }
      });
  });
  try {
    for (const d of [recipient, control]) fs.mkdirSync(d, { mode: 0o700 });
    run('initdb', ['-D', data, '-U', 'oi_test', '-A', 'trust', '--no-locale', '--encoding=UTF8']);
    run('pg_ctl', ['-D', data, '-l', path.join(dir, 'pg.log'), '-o',
      '-p ' + port + ' -h 127.0.0.1 -k ' + dir, '-w', 'start']);
    started = true;
    run('createdb', ['-h', '127.0.0.1', '-p', String(port), '-U', 'oi_test', 'oi_test']);
    // Bootstrap only the predecessor FK anchor. Apply the actual Auth migrations,
    // including SQL-only constraints and immutable audit triggers omitted by db push.
    const pg = ['-X', '-h', '127.0.0.1', '-p', String(port), '-U', 'oi_test', '-d', 'oi_test', '-v', 'ON_ERROR_STOP=1'];
    const sql = (text: string) => run('psql', [...pg, '-c', text]);
    sql('CREATE TABLE users (id UUID PRIMARY KEY)');
    for (const name of [
      '20260714000001_add_machine_principal_client', '20260718000100_minimal_auth_v1_additive',
      '20260721000100_add_external_ref_idempotent', '20260721000300_add_request_digest',
      '20260820000100_allow_ownerless_agent_principal', '202609140001_canonical_identity_foundation',
    ]) run('psql', [...pg, '-f', path.join('prisma/migrations', name, 'migration.sql')]);
    const mcp = 'agent-core-mcp-conversation-v1';
    const row = getV1AudienceDefinitions().find((entry) => entry.audienceId === mcp)!;
    await db.authAudience.create({ data: { ...row, acceptedPrincipalTypes: [...row.acceptedPrincipalTypes],
      registeredScopes: [...row.registeredScopes] } });
    const mcpSecret = generateClientSecret();
    const old = await db.machineClient.create({ data: { clientId: 'synthetic-mcp', secretHash: hashClientSecret(mcpSecret),
      principal: { create: { principalType: 'service' } }, allowedResources: [], allowedScopes: [],
      accessGrants: { create: { audienceId: mcp, scopes: ['conversation.access'] } } } });
    const snapshot = async () => createHash('sha256').update(JSON.stringify(await db.machineClient.findUnique({
      where: { id: old.id }, include: { accessGrants: true, principal: true },
    }))).digest('hex');
    const before = await snapshot();
    const coordinates = await cli('identify');
    const close_at = Date.now() + 600000;
    let previous: string | null = null;
    const write = (file: string, obj: unknown) =>
      fs.writeFileSync(path.join(control, file + '.json'), JSON.stringify(obj), { mode: 0o600 });
    function mandate(phase: Phase): Mandate {
      return { ...coordinates, target, migration_id: 'owner-inquiry-v1', operator_id: 'test-operator',
        reason: 'isolated-test', approval_ref: 'approve-' + phase, operation_id: randomUUID(), phase,
        environment: 'isolated', verifier_id: 'test-verifier', verification_ref: 'checked-' + phase,
        previous_receipt_sha256: previous, expires_at: Date.now() + 300000, close_at,
        revocation_ref: 'isolated-close', attempts: 1, core_disabled: true, protected_handling: true, revocation_ready: true };
    }
    const approve = async (m: Mandate) => {
      write('mandate', m);
      const { operation_id, plan_sha256, status } = await cli('plan');
      assert.equal(status, 'plan');
      write('approval', { operation_id, plan_sha256 });
      return { operation_id, plan_sha256 };
    };
    const readback = async () => {
      const r = await cli('readback');
      previous = r.receipt_sha256;
      assert.equal(r.status, 'readback');
      assert.deepEqual(await cli('apply'), r);
    };
    await t.test('no implicit grant, reserved IDs, stale plan and audit failure fail closed', async () => {
      await cli('plan', false);
      const m = mandate('registry');
      for (const patch of [{ attempts: 2 }, { core_disabled: false }, { expires_at: Date.now() - 1 },
        { verifier_id: m.operator_id }, { target: { ...target, client_id: old.clientId } }]) {
        write('mandate', { ...m, ...patch });
        await cli('plan', false);
      }
      await approve(m);
      write('mandate', { ...m, reason: 'other' });
      await cli('apply', false);
      write('mandate', m);
      sql("ALTER TABLE auth_security_audits ADD CONSTRAINT fixture_fault CHECK (result <> 'success')");
      await cli('apply', false);
      assert.equal(await db.authAudience.count({ where: { audienceId: resource } }), 0);
      assert.equal(await db.authSecurityAudit.count(), 0);
      await cli('readback', false);
      sql('ALTER TABLE auth_security_audits DROP CONSTRAINT fixture_fault');
      await cli('apply', false);
      fs.renameSync(control, control + '-aborted');
      fs.mkdirSync(control, { mode: 0o700 });
    });

    const registry = mandate('registry');
    const registryApproval = await approve(registry);
    const clones = await Promise.all([cli('apply'), cli('apply')]);
    assert.deepEqual(clones.map((r) => r.status).sort(), ['committed', 'readback']);
    await readback();
    const supply = mandate('supply');
    const supplied = await approve(supply);
    await cli('apply'); // Discard the response. Recover using the original journal.
    await readback();
    const staged = path.join(control, 'pending.owner-inquiry.client.json');
    assert.equal(fs.statSync(staged).mode & 0o777, 0o600);
    assert.equal(fs.existsSync(destination), false);
    const credential = JSON.parse(fs.readFileSync(staged, 'utf8'));
    assert.deepEqual(Object.keys(credential).sort(), ['client_id', 'client_secret', 'connector_subject']);
    assert.equal(credential.connector_subject, target.principal_id);
    const secret = credential.client_secret as string;
    write('mandate', registry);
    write('approval', registryApproval);
    await cli('apply', false);
    await t.test('one transfer, one independent acknowledgement and no stale replay', async () => {
      const delivery = mandate('deliver');
      await approve(delivery);
      fs.renameSync(recipient, recipient + '-bound');
      fs.mkdirSync(recipient, { mode: 0o700 });
      await cli('apply', false);
      assert.equal(fs.existsSync(destination), false);
      fs.rmdirSync(recipient);
      fs.renameSync(recipient + '-bound', recipient);
      fs.chmodSync(staged, 0o640);
      await cli('apply', false);
      fs.chmodSync(staged, 0o600);
      await cli('apply');
      await readback();
      assert.equal(fs.existsSync(staged), false);
      assert.equal(fs.statSync(destination).mode & 0o777, 0o600);
      assert.ok(fs.readFileSync(destination, 'utf8') === JSON.stringify(credential));
      fs.renameSync(destination, destination + '.held');
      await cli('apply', false);
      assert.equal(fs.existsSync(destination), false);
      fs.renameSync(destination + '.held', destination);
    });

    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    Object.assign(process.env, { DATABASE_URL: url, JWT_ISSUER: 'auth-service', AUTH_CONTRACT_MODE: 'v1',
      PORT: '0', AUTH_HTTP_BIND_HOST: '127.0.0.1', RATE_LIMIT_MAX_REQUESTS: '20',
      JWT_SECRET: generateClientSecret(), JWT_KID: 'owner-inquiry-test', RATE_LIMIT_LOGIN_MAX_FAILS: '200',
      JWT_PRIVATE_KEY: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
      JWT_PRIVATE_KEY_FILE: '', JWT_PREVIOUS_PUBLIC_KEYS: '' });
    console.warn = (...values: unknown[]) => { logs.push(values.map(String).join(' ')); };
    const signer = await import('../../src/lib/oauth/v1/signer.js');
    signer.initializeV1TokenIssuer();
    const { createOAuthRouter } = await import('../../src/routes/oauth.js');
    const app = express();
    app.use(express.urlencoded({ extended: false }));
    app.use('/oauth', createOAuthRouter());
    app.use((error: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(error.status || 500).json({ error: error.message });
    });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const endpoint = 'http://127.0.0.1:' + (server.address() as net.AddressInfo).port + '/oauth/token';
    const form = new URLSearchParams({ grant_type: 'client_credentials', resource, scope }).toString();
    const post = async (body = form, id = target.client_id, value = secret) => {
      const r = await fetch(endpoint, { method: 'POST', headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: 'Basic ' + Buffer.from(id + ':' + value).toString('base64'),
      }, body });
      assert.equal(r.headers.get('cache-control'), 'no-store');
      assert.equal(r.headers.get('pragma'), 'no-cache');
      return { code: r.status, body: await r.json() as any };
    };
    const denied = async (...args: Parameters<typeof post>) => {
      const r = await post(...args);
      assert.ok([400, 401, 503].includes(r.code), 'unexpected response ' + r.code);
      assert.ok(!('access_token' in r.body));
    };
    await denied();
    await approve(mandate('acknowledge'));
    await cli('apply');
    await readback();
    const result = await post();
    assert.equal(result.code, 200);
    assert.deepEqual(Object.keys(result.body).sort(), ['access_token', 'expires_in', 'scope', 'token_type']);
    assert.equal(result.body.scope, scope);
    assert.equal(result.body.expires_in, 600);
    assert.equal(result.body.token_type, 'Bearer');
    const claims = signer.verifyV1DirectMachineToken(result.body.access_token, resource);
    assert.equal(claims.principal_type, 'service');
    assert.equal(claims.sub, target.principal_id);
    assert.equal(claims.client_id, target.client_id);
    assert.equal(claims.scope, scope);
    assert.equal(claims.iss, 'auth-service');
    assert.equal(claims.exp - claims.iat, 600);
    assert.deepEqual(Object.keys(claims).sort(),
      ['iss','sub','aud','client_id','principal_type','version','scope','type','token_use','jti','iat','nbf','exp'].sort());
    assert.notEqual(claims.jti, signer.verifyV1DirectMachineToken((await post()).body.access_token, resource).jti);
    // Opt in only with an explicit reviewed Core source pin. Replace transport
    // only. Use this test's real issuer and the actual Core token verifier.
    let paired: (() => Promise<number>) | undefined;
    const core = process.env.TEST_OWNER_INQUIRY_CORE_ROOT;
    const sha = process.env.TEST_OWNER_INQUIRY_CORE_SHA;
    if (core || sha || process.env.TEST_OWNER_INQUIRY_CORE_TLS === '1') {
      assert.ok(core && sha && /^[0-9a-f]{40}$/.test(sha));
      const paths = ['packages/product-api/src/owner-inquiry/auth.js',
        'packages/product-api/src/owner-inquiry/protocol.js', 'packages/product-api/src/scheduler-auth.js',
        'packages/notification-ingress/src/auth.js', 'packages/product-api/src/owner-inquiry/config.js',
        'packages/product-api/src/owner-inquiry/issuer-tls.js', 'packages/agent-provisioning/src/trusted-native-tool-policy.js'];
      const git = (...args: string[]) => run('/usr/bin/git', ['-C', core, ...args]).toString().trim();
      assert.equal(git('rev-parse', 'HEAD'), sha);
      assert.equal(git('diff', '--name-only', sha, '--', ...paths), '');
      const { authenticate } = await import(pathToFileURL(path.resolve(core, paths[0])).href);
      const { getWorkflowKeyring } = await import('../../src/lib/oauth/workflow-keyring.js');
      const cfg = { auth_origin: 'https://synthetic.invalid', jwks_url: 'https://synthetic.invalid/.well-known/jwks.json',
        client_id: target.client_id, subject_id: target.principal_id, issuer: 'auth-service' };
      const basic = 'Basic ' + Buffer.from(target.client_id + ':' + secret).toString('base64');
      let requests = 0;
      paired = () => authenticate(cfg, basic, Date.now, async (url: string, req: RequestInit) => {
        if (url === cfg.jwks_url && req.method === 'GET') {
          return { status: 200, body: { keys: getWorkflowKeyring().jwksKeys } };
        }
        assert.equal(url, cfg.auth_origin + '/oauth/token');
        assert.equal(req.method, 'POST');
        requests++;
        const response = await fetch(endpoint, { ...req, redirect: 'error' });
        return { status: response.status, body: await response.json() };
      });
      await t.test('pinned Core validates each fresh Auth token without a cache', async () => {
        assert.ok(await paired!() > Date.now());
        assert.ok(await paired!() > Date.now());
        assert.equal(requests, 2);
      });
    }
    await t.test('no extra, duplicate, malformed, cross-profile or unapproved grant', async () => {
      for (const bad of ['*', 'inquiry.*', scope + ' ' + scope, scope + ' inquiry.write', 'conversation.access', '']) {
        await denied(form.replace(scope, encodeURIComponent(bad)));
      }
      await denied(form + '&scope=' + scope);
      await denied(form + '&task_id=synthetic');
      await denied(form + '&resource=' + resource);
      await denied(form.replace('client_credentials', 'refresh_token'));
      await denied(form, old.clientId, mcpSecret);
      await denied(form, target.client_id, generateClientSecret());
      const id = target.machine_client_id;
      await db.machineClient.update({ where: { id }, data: { status: 'revoked' } });
      await denied();
      await db.machineClient.update({ where: { id }, data: { status: 'active' } });
      const current = await db.machineClient.findUniqueOrThrow({ where: { id } });
      await db.machineClient.update({ where: { id: old.id }, data: { secretHash: current.secretHash } });
      await denied();
      await db.machineClient.update({ where: { id: old.id }, data: { secretHash: old.secretHash, updatedAt: old.updatedAt } });
      const p = { id: target.principal_id };
      await db.machinePrincipal.update({ where: p, data: { status: 'disabled' } });
      await denied();
      await db.machinePrincipal.update({ where: p, data: { status: 'active', principalType: 'agent', agentId: 'synthetic' } });
      await denied();
      await db.machinePrincipal.update({ where: p, data: { principalType: 'service', agentId: null } });
      const grant = { audienceId: resource, machineClientId: id };
      await db.machineAccessGrant.updateMany({ where: grant, data: { version: 2 } });
      await denied();
      await db.machineAccessGrant.updateMany({ where: grant, data: { version: 1 } });
      await db.machineAccessGrant.create({ data: { ...grant, machineClientId: old.id, scopes: [scope] } });
      await denied();
      await denied(form, old.clientId, mcpSecret);
      await db.machineAccessGrant.deleteMany({ where: { ...grant, machineClientId: old.id } });
      await db.machineAccessGrant.deleteMany({ where: grant });
      await denied();
      await db.machineAccessGrant.create({ data: { ...grant, scopes: [scope] } });
    });
    const local = await startPair(t, dir);
    const basic = 'Basic ' + Buffer.from(target.client_id + ':' + secret).toString('base64');
    const headers = { Authorization: basic, 'Content-Type': 'application/x-www-form-urlencoded' };
    const wire = { method: 'POST', path: local.token, headers };
    const jwks = { method: 'GET', path: local.keys };
    await t.test('private channel shares the application, issuer and limiter with the fenced business listener', async () => {
      assert.equal((await local.ordinary('/api/health')).status, 200);
      const oldInquiry = await local.ordinary(local.token, { method: 'POST', headers: {
        ...headers, 'X-Owner-Inquiry-TLS': '1',
      }, body: form });
      assert.equal(oldInquiry.status, 400);
      assert.equal(oldInquiry.headers.get('cache-control'), 'no-store');
      const legacy = await local.ordinary(local.token, { method: 'POST', headers: {
        ...headers, Authorization: 'Basic ' + Buffer.from(old.clientId + ':' + mcpSecret).toString('base64'),
      }, body: new URLSearchParams({ grant_type: 'client_credentials', resource: mcp, scope: 'conversation.access' }).toString() });
      assert.equal(legacy.status, 200);
      const first = await local.ordinary(local.keys);
      const second = await local.direct(jwks);
      assert.equal(second.status, 200);
      assert.deepEqual(second.json, await first.json());
      assert.equal(Number(second.headers['ratelimit-remaining']), Number(first.headers.get('ratelimit-remaining')) - 1);
      const response = await local.direct(wire, form);
      assert.equal(response.status, 200);
      assert.equal(response.headers['cache-control'], 'no-store');
      const claims = signer.verifyV1DirectMachineToken(response.json.access_token, resource);
      assert.equal(claims.sub, target.principal_id);
      assert.equal(claims.iss, 'auth-service');
      assert.equal(claims.scope, scope);
      assert.notEqual(claims.jti, signer.verifyV1DirectMachineToken(result.body.access_token, resource).jti);
      assert.ok(!logs.join(' ').includes(response.json.access_token));
    });
    await t.test('private channel refuses other endpoints, bodies, proxy metadata and weaker TLS', async () => {
      await assert.rejects(local.direct({ ...jwks, maxVersion: 'TLSv1.2' }));
      for (const options of [{ path: '/api/health' }, { ...jwks, method: 'HEAD' }, { ...jwks, headers: { Authorization: basic } },
        { ...jwks, headers: { Host: '127.0.0.1:14432' } }, { ...jwks, headers: { Forwarded: 'for=fixture' } }]) {
        assert.equal((await local.direct(options)).status, 400);
      }
      for (const extra of [{ 'X-Forwarded-For': '127.0.0.1' }, { 'Proxy-Authorization': basic },
        { Cookie: 'synthetic' }, { 'Content-Type': 'application/json' }]) {
        assert.equal((await local.direct({ ...wire, headers: { ...headers, ...extra } }, form)).status, 400);
      }
      for (const path of ['/oauth/token?', '/oauth/TOKEN', '/oauth/token/', '/oauth/authorize']) {
        assert.equal((await local.direct({ ...wire, path }, form)).status, 400);
      }
      for (const data of [form.replace('client_credentials', 'refresh_token'), form + '&scope=' + scope,
        form + '&extra=fixture', form.replace(scope, 'wrong.scope!'), form.replace(resource, mcp), form + '\n',
        form.replace('client_credentials', 'authorization_code'), form.replace('inquiry.read', 'inquiry.fail')]) {
        const denied = await local.direct(wire, data);
        assert.equal(denied.status, 400);
        assert.ok(!denied.json.access_token);
      }
    });
    let verifyRevoke: (() => Promise<void>) | undefined;
    if (core && process.env.TEST_OWNER_INQUIRY_CORE_TLS === '1') {
      await t.test('reviewed Core authenticates over direct HTTPS with ephemeral PKI', async () => {
        verifyRevoke = await local.pairCore(core, target.principal_id, target.client_id, basic);
      });
    }
    // A missing delivery location must never prevent forward revocation.
    fs.renameSync(recipient, recipient + '-unavailable');
    await approve(mandate('revoke'));
    await cli('apply');
    await readback();
    await denied();
    if (verifyRevoke) await verifyRevoke();
    assert.equal((await local.direct(wire, form)).status, 401);
    for (let i = 0; i < 20; i++) {
      if ((await local.direct(jwks)).status === 429) break;
    }
    assert.equal((await local.ordinary(local.keys)).status, 429);
    assert.equal((await local.ordinary('/api/health')).status, 200);
    if (paired) await assert.rejects(paired(), (error: any) => error.status === 401);
    assert.equal(signer.verifyV1DirectMachineToken(result.body.access_token, resource).sub, target.principal_id);
    write('mandate', supply);
    write('approval', supplied);
    await cli('apply', false);
    assert.equal(await snapshot(), before);
    const journal = await db.authSecurityAudit.findMany();
    const audit = await db.grantChangeAudit.findMany();
    assert.equal(journal.length, 5);
    assert.ok(journal.every((row) => row.result === 'success'));
    await assert.rejects(db.authSecurityAudit.deleteMany());
    await assert.rejects(db.grantChangeAudit.deleteMany());
    assert.equal(audit.length, 2);
    assert.equal(audit.find((entry) => entry.changeType === 'revoke')?.expectedGrantVersion, 1);
    assert.equal(await db.machineAccessGrant.count({ where: { audienceId: resource } }), 0);
    const outputs = logs.join(' ') + JSON.stringify({ journal, audit });
    for (const value of [secret, result.body.access_token, mcpSecret, form, url, dir]) assert.ok(!outputs.includes(value));
  } finally {
    console.warn = originalWarn;
    server?.close();
    await db.$disconnect();
    if (started) run('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop']);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
