import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import fs from 'node:fs';
import { Server } from 'node:https';
import test from 'node:test';
import { bindTraceTestChannel, consumeTraceRequest } from '../../src/lib/oauth/v1/trace-channel.js';
import { canonical, challenge, digest, oldTicketsDrained, verifyFence } from '../../src/lib/oauth/v1/trace-fence.js';
import { trustedScript } from './trace-lab.js';
import { start } from './trace-start.js';

test('ACC-AWTA-009: only the six reviewed launches, no externally selected code or grants', () => {
  const key = generateKeyPairSync('ed25519').publicKey.export({ format: 'pem', type: 'spki' });
  const base = { op: 'start', tenantId: 'tenant', environmentId: 'test', signerKeyId: 'test-supervisor', publicKey: key };
  const admitted = [];
  for (const resolver of [undefined, false, true]) {
    for (const profile of [undefined, 'other', 'podcast-five']) {
      for (const pgLab of [undefined, 'other', 'docker-private']) {
        const request = JSON.parse(JSON.stringify({ ...base, resolver, profile, pgLab }));
        if (start.safeParse(request).success) admitted.push([resolver, profile, pgLab]);
      }
    }
  }
  assert.deepEqual(admitted, [
    [undefined, undefined, undefined], [undefined, undefined, 'docker-private'],
    [true, undefined, undefined], [true, undefined, 'docker-private'],
    [true, 'podcast-five', undefined], [true, 'podcast-five', 'docker-private'],
  ]);
  for (const property of ['pgScript', 'pgScriptSha256', 'command', 'db', 'grants', 'clientId', 'scope']) {
    assert.equal(start.safeParse({ ...base, pgLab: 'docker-private', [property]: 'external' }).success, false);
  }
  assert.ok(trustedScript().length > 0);
});

test('ACC-AWTA-002: no binding outside test V1, no direct issue from an unbound request', () => {
  const { NODE_ENV, AUTH_CONTRACT_MODE } = process.env;
  try {
    for (const [env, mode] of [['production', 'v1'], ['development', 'v1'], ['test', 'v0'], ['test', 'v1_shadow']]) {
      process.env.NODE_ENV = env;
      process.env.AUTH_CONTRACT_MODE = mode;
      const server = new Server();
      const count = server.listenerCount('secureConnection');
      assert.throws(() => bindTraceTestChannel(server, () => true), /not available/);
      assert.equal(server.listenerCount('secureConnection'), count);
    }
    process.env.NODE_ENV = 'test';
    process.env.AUTH_CONTRACT_MODE = 'v1';
    const server = new Server();
    const count = server.listenerCount('secureConnection');
    bindTraceTestChannel(server, () => true);
    assert.equal(server.listenerCount('secureConnection'), count + 1);
    assert.equal(server.listening, false);
    const request = { clientId: '', clientSecret: '', resource: 'workflow-trace', scope: 'trace.inspect' };
    assert.throws(() => consumeTraceRequest(request), { category: 'trace_channel_closed' });
  } finally {
    for (const [name, value] of Object.entries({ NODE_ENV, AUTH_CONTRACT_MODE })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('ACC-AWTA-006: revocation is bound to one plan and closure, prior tickets have an independent horizon', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const now = Date.now();
  const plan = { tenantId: 'tenant', environmentId: 'test', clientId: 'reader', operation: 'REVOKE' as const,
    changeId: randomUUID(), opensAt: String(now - 2), closesAt: String(now + 50), before: { version: 1 }, after: null };
  const closedEpoch = randomUUID();
  const closedAt = String(now - 1);
  const record = { changeId: plan.changeId, closedEpoch, closedAt, inFlight: 0 };
  const envelope = { kind: 'FENCE', signerKeyId: 'test-supervisor', body: {
    ...challenge(plan), closedEpoch, issuedAt: String(now), expiresAt: plan.closesAt, closureDigest: digest(record),
  } };
  const signature = sign(null, Buffer.from(canonical(envelope)), privateKey).toString('base64url');
  const bytes = canonical({ ...envelope, signature });
  const trust = { signerKeyId: envelope.signerKeyId, publicKey, currentClosure(epoch: string) {
    assert.equal(epoch, closedEpoch);
    return { record, closedAt };
  } };
  assert.equal(verifyFence(plan, bytes, trust, now).closedEpoch, closedEpoch);
  assert.throws(() => verifyFence({ ...plan, clientId: 'source' }, bytes, trust, now));
  assert.throws(() => verifyFence(plan, bytes, trust, Number(plan.closesAt)));
  assert.throws(() => verifyFence(plan, bytes, { ...trust, currentClosure() {
    return { record: { ...record, closedEpoch: randomUUID() }, closedAt };
  } }, now));
  assert.equal(oldTicketsDrained(100, []), false);
  assert.equal(oldTicketsDrained(100, [760, 761]), false);
  assert.equal(oldTicketsDrained(100, [761, 762]), true);
});

// Review direct references when a new issuer, verifier or grant path appears.
// This inventory only sees literal references. It does not prove reachability.
test('ACC-AWTA-002/009: inventory of Trace references and isolation-only hooks', () => {
  const roles = {
    'cut/wti/installation.ts': 'closed V1 probe inventory',
    'lib/oauth/service.ts': 'legacy registration',
    'lib/oauth/token-issuance.ts': 'legacy issue',
    'lib/oauth/v1/contract.ts': 'frozen bundle',
    'lib/oauth/v1/direct.ts': 'dedicated direct client',
    'lib/oauth/v1/exchange.ts': 'no delegation',
    'lib/oauth/v1/grant-migration.ts': 'separate grants',
    'lib/oauth/v1/signer.ts': 'token profile',
    'lib/oauth/v1/trace-channel.ts': 'channel definition',
    'lib/oauth/v1/trace-fence.ts': 'closure',
    'lib/oauth/v1/trace-migration.ts': 'audit and readback',
    'routes/oauth.ts': 'request binding',
  };
  const paths = [];
  for (const name of fs.readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    if (!/\.[cm]?[jt]sx?$/.test(name)) continue;
    const source = fs.readFileSync('src/' + name, 'utf8');
    if (/workflow-trace|traceResource|trace-(channel|migration|fence)|trace\.(inspect|causal\.read|payload\.read|session\.full|export)/.test(source)) {
      paths.push(name);
    }
    if (name !== 'lib/oauth/v1/trace-channel.ts') {
      assert.ok(!/bindTraceTestChannel|verifyTraceForm/.test(source), name);
    }
  }
  assert.deepEqual(paths.sort(), Object.keys(roles).sort());
});
