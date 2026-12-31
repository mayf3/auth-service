import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import https from 'node:https';
import type { Readable } from 'node:stream';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { canonical, digest } from '../../src/lib/oauth/v1/trace-fence.js';

function spawnAuth() {
  const child = spawn(process.execPath, ['--import', 'tsx', 'tests/isolated/workflow-trace-auth-v1.ts'], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
    stdio: ['pipe', 'ignore', 'pipe', 'pipe', 'pipe'],
  });
  const lines = (fd: 3 | 4) => createInterface({ input: child.stdio[fd] as Readable })[Symbol.asyncIterator]();
  const custody = lines(3);
  const records = lines(4);
  const exit = once(child, 'exit');
  const logs: string[] = [];
  child.stderr!.on('data', chunk => logs.push(String(chunk)));
  const send = (record: unknown) => child.stdin!.write(JSON.stringify(record) + '\n');
  const read = async () => JSON.parse((await records.next()).value!);
  return { child, custody, send, read, exit, logs };
}

for (const [resolver, podcast] of [[false, false], [true, false], [true, true]]) test(
  'ACC-AWTA-006/009: parent-only startup, tokens, real directory, fenced readback and cleanup' +
    (podcast ? ' with podcast-five' : resolver ? ' with isolated EAPR resolution' : ' without EAPR'),
  { timeout: 120000 }, async () => {
    const { child, custody, send, read, exit, logs } = spawnAuth();
    const keys = generateKeyPairSync('ed25519');
    const start = { op: 'start', tenantId: 'tenant', environmentId: 'test',
      signerKeyId: 'test-supervisor', publicKey: keys.publicKey.export({ format: 'pem', type: 'spki' }) };
    send({ ...start, ...(resolver && { resolver: true }), ...(podcast && { profile: 'podcast-five' }),
      pgLab: process.env.WTI_TEST_PG_LAB });
    try {
      const ready = await read();
      assert.equal(ready.event, 'ready');
      assert.equal(ready.pid, child.pid);
      assert.notEqual(ready.pid, ready.directoryPid);
      const wire = JSON.parse((await custody.next()).value!);
      assert.ok((await custody.next()).done);
      assert.notEqual(wire.directoryOrigin, wire.origin);
      const ca = fs.readFileSync(wire.caFile);
      const clients = wire.clients;
      const secrets = Object.keys(clients).map(name => clients[name].secret);
      const count = podcast ? 14 : resolver ? 11 : 10;
      assert.equal(secrets.length, count);
      assert.equal(new Set(secrets).size, count);
      assert.equal(new Set(Object.keys(clients).map(k => clients[k].clientId)).size, count);
      assert.equal(new Set(Object.keys(clients).map(k => clients[k].principalId)).size, podcast ? 12 : 9);
      const assignees = podcast ? ['assignee', 'assignee2', 'assignee3', 'assignee4', 'assignee5']
        : ['assignee', 'assignee2'];
      assert.deepEqual(Object.keys(clients).filter(k => k.startsWith('assignee')).sort(), assignees);
      assert.equal(new Set(assignees.map(k => clients[k].agentId)).size, assignees.length);
      assert.equal(new Set(assignees.map(k => clients[k].principalId)).size, assignees.length);
      assert.equal(Object.hasOwn(clients, 'resolver'), resolver);
      assert.equal(clients.reader.principalId, clients.source.principalId);
      assert.notEqual(clients.reader.clientId, clients.source.clientId);
      const request = (url: string, authorization: string, body?: string) => new Promise<any>((resolve, reject) => {
        const req = https.request(url, { ca, method: body ? 'POST' : 'GET', headers: {
          authorization, ...(body && { 'content-type': 'application/x-www-form-urlencoded' }),
        } }, res => {
          let text = '';
          res.on('data', bytes => { text += bytes; });
          res.on('end', () => {
            if (res.statusCode !== 200) return reject(new Error('Rejected: ' + res.statusCode));
            try { resolve(JSON.parse(text)); } catch { reject(new Error('Invalid JSON')); }
          });
        });
        req.on('error', reject);
        req.end(body);
      });
      const token = async (name: string, resource: string, scope: string) => {
        const client = clients[name];
        const auth = 'Basic ' + Buffer.from(client.clientId + ':' + client.secret).toString('base64');
        const record = await request(wire.origin + '/oauth/token', auth,
          new URLSearchParams({ grant_type: 'client_credentials', resource, scope }).toString());
        assert.equal(record.scope, scope);
        secrets.push(record.access_token);
        return record.access_token;
      };
      const mint = () => token('reader', 'workflow-trace',
        'trace.causal.read trace.inspect trace.payload.read trace.session.full');
      await mint();
      await assert.rejects(token('reader', 'svc-workflow', 'workflow.read'), /Rejected: 400/);
      await assert.rejects(token('source', 'workflow-trace', 'trace.inspect'), /Rejected: 400/);
      await assert.rejects(token('reader', 'workflow-trace', 'trace.export'), /Rejected: 400/);
      await assert.rejects(token('inspector', 'workflow-trace', 'trace.session.full'), /Rejected: 400/);
      await token('forum', 'svc-forum', 'forum.read forum.write');
      await token('kick', 'svc-workflow', 'workflow.execute');
      await token('admission', 'agent-directory', 'agent.directory.read');
      const readToken = await token('admission', 'identity-directory', 'auth.directory.read');
      const path = '/api/v1/directory/principals/' + clients.assignee.principalId + '/agent';
      const principal = await request(wire.directoryOrigin + path, 'Bearer ' + readToken);
      assert.equal(principal.agentId, clients.assignee.agentId);
      await assert.rejects(request(wire.origin + path, 'Bearer ' + readToken));
      await assert.rejects(request(wire.directoryOrigin + path,
        'Bearer ' + await token('source', 'svc-workflow', 'workflow.read')));
      const exact = (id: string) => '/api/v1/agent-principals/' + id + '/agent';
      const target = exact(clients.assignee.principalId);
      const audience = 'agent-principal-resolution';
      const scope = 'auth.agent.resolve';
      await assert.rejects(token('scheduler', audience, scope), /Rejected: 4\d\d/);
      await assert.rejects(token('admission', audience, scope), /Rejected: 4\d\d/);
      await assert.rejects(request(wire.directoryOrigin + target, 'Bearer ' + readToken),
        resolver ? /Rejected: 401/ : /Rejected: 404/);
      if (resolver) {
        assert.equal(clients.resolver.principalId, clients.scheduler.principalId);
        assert.equal(clients.resolver.agentId, clients.scheduler.agentId);
        assert.notEqual(clients.resolver.clientId, clients.scheduler.clientId);
        const bearer = 'Bearer ' + await token('resolver', audience, scope);
        const resolve = (path: string) => request(wire.directoryOrigin + path, bearer);
        for (const name of assignees) {
          const { principalId, agentId } = clients[name];
          assert.deepEqual(await resolve(exact(principalId)), { principalId, agentId });
          assert.deepEqual(await resolve(exact(principalId.toUpperCase())), { principalId, agentId });
        }
        if (podcast) {
          for (const name of assignees) {
            await token(name, 'svc-workflow', 'workflow.read');
            await token(name, 'svc-workflow', 'workflow.execute');
            await assert.rejects(token(name, 'workflow-trace', 'trace.inspect'), /Rejected: 4\d\d/);
            await assert.rejects(token(name, audience, scope), /Rejected: 4\d\d/);
          }
          // A return adds a Visit, not an extra identity. Check fresh resolution and issuance.
          const { principalId, agentId } = clients.assignee3;
          assert.deepEqual(await resolve(exact(principalId)), { principalId, agentId });
          await token('assignee3', 'svc-workflow', 'workflow.execute');
        }
        await assert.rejects(resolve(exact(randomUUID())), /Rejected: 404/);
        await assert.rejects(resolve(exact(clients.admission.principalId)), /Rejected: 422/);
        await assert.rejects(resolve(exact('not-a-uuid')), /Rejected: 400/);
        await assert.rejects(resolve(target + '?list=1'), /Rejected: 400/);
        await assert.rejects(resolve(path), /Rejected: 401/);
        await assert.rejects(resolve('/.well-known/jwks.json'), /Rejected: 404/);
        await assert.rejects(request(wire.origin + target, bearer), /Rejected: 404/);
        const dispatch = await token('scheduler', 'svc-workflow', 'workflow.read');
        await assert.rejects(request(wire.directoryOrigin + target, 'Bearer ' + dispatch), /Rejected: 401/);
        await assert.rejects(token('resolver', 'svc-workflow', 'workflow.read'), /Rejected: 4\d\d/);
        await assert.rejects(token('resolver', 'workflow-trace', 'trace.inspect'), /Rejected: 4\d\d/);
        await assert.rejects(token('resolver', 'identity-directory', 'auth.directory.read'), /Rejected: 4\d\d/);
      }
      send({ op: 'revoke' });
      const challenge = await read();
      assert.equal(challenge.event, 'fence');
      assert.equal(challenge.body.planDigest, digest(challenge.plan));
      assert.equal(challenge.body.clientId, clients.reader.clientId);
      assert.equal(challenge.body.afterDigest, digest(null));
      await assert.rejects(mint());
      const closedAt = String(Date.now());
      const closure = {
        closedAt, closedEpoch: randomUUID(), tenantId: start.tenantId, environmentId: start.environmentId,
        changeId: challenge.plan.changeId,
        processes: [{ pid: process.pid, role: 'isolated-no-readers', isolated: true, inFlight: 0 }],
      };
      const envelope = {
        kind: 'FENCE', signerKeyId: start.signerKeyId, body: {
          ...challenge.body, issuedAt: closedAt, expiresAt: challenge.plan.closesAt,
          closedEpoch: closure.closedEpoch, closureDigest: digest(closure),
        },
      };
      const signature = sign(null, Buffer.from(canonical(envelope)), keys.privateKey).toString('base64url');
      send({ op: 'commit', fence: JSON.parse(canonical({ ...envelope, signature })), closure });
      const revoked = await read();
      assert.equal(revoked.event, 'revoked');
      assert.equal(revoked.changeId, closure.changeId);
      assert.ok(revoked.readback && revoked.directDenied && revoked.issuerStopped);
      await assert.rejects(mint());
      if (resolver) await assert.rejects(token('resolver', audience, scope));
      send({ op: 'stop' });
      const result = await read();
      assert.equal(result.event, 'stopped');
      assert.ok(result.clean && !fs.existsSync(wire.caFile));
      assert.equal((await exit)[0], 0);
      const captured = JSON.stringify({ logs, challenge, ready, revoked, result });
      assert.ok(!secrets.some(secret => captured.includes(secret)));
    } finally {
      child.stdin!.end();
      await exit;
    }
  });

test('untrusted initiation produces no customer material', async () => {
  const session = spawnAuth();
  session.send({ op: 'start', clientId: 'unauthorized' });
  assert.equal((await session.read()).event, 'refused');
  assert.ok((await session.custody.next()).done);
  assert.equal((await session.exit)[0], 1);
});

test('unknown podcast profile or missing resolver refuses before custody', async () => {
  const key = generateKeyPairSync('ed25519').publicKey.export({ format: 'pem', type: 'spki' });
  for (const request of [{ profile: 'podcast-five' }, { profile: 'other', resolver: true }]) {
    const session = spawnAuth();
    session.send({ op: 'start', tenantId: 'tenant', environmentId: 'test',
      signerKeyId: 'test-supervisor', publicKey: key, ...request });
    assert.equal((await session.read()).event, 'refused');
    assert.ok((await session.custody.next()).done);
    assert.equal((await session.exit)[0], 1);
  }
});

test('private PG selection rejects external scripts and unknown backends', async () => {
  const key = generateKeyPairSync('ed25519').publicKey.export({ format: 'pem', type: 'spki' });
  for (const args of [{ pgLab: 'other' }, { pgScript: 'pg16.py' },
    { pgLab: 'docker-private', pgScript: 'pg16.py', pgScriptSha256: '0'.repeat(64) }]) {
    const session = spawnAuth();
    session.send({ op: 'start', tenantId: 'tenant', environmentId: 'test',
      signerKeyId: 'test-supervisor', publicKey: key, ...args });
    assert.equal((await session.read()).event, 'refused');
    assert.ok((await session.custody.next()).done);
    assert.equal((await session.exit)[0], 1);
  }
});
