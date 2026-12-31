import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import type { StateFDatabase } from '../../src/cut/state-f/index.js';
import { fixture, laboratory, token } from './state-f-lab.js';

const { agent, actor, target } = fixture;
const principal = randomUUID();
const active = {
  client: target, principal, linkedPrincipal: principal, clientStatus: 'active', principalStatus: 'active',
  kind: 'agent', agent, clientRef: 'agentcore:v1:client:' + agent, principalRef: 'agentcore:v1:principal:' + agent,
};
const trusted = {
  client: actor.clientId, principal: actor.principalId, clientStatus: 'active',
  principalStatus: 'active', kind: 'service', serviceOnly: true, grantMatches: true,
};
const source = { database: 'local_fixture', role: 'reader' };
const snapshot = { db: source.database, role: source.role, ro: 'on', isolation: 'repeatable read', rls: 'off', standby: false };
async function setup() {
  const store = {
    statements: [] as string[], reads: 0, transactions: 0, snapshot: [snapshot],
    caller: [trusted], rows: [active] as unknown, before: async () => {},
  };
  const db: StateFDatabase = {
    async $transaction(fn, options) {
      assert.equal(options.isolationLevel, 'RepeatableRead');
      assert(options.timeout <= 5000 && options.timeout > 0);
      store.transactions++;
      const sql: string[] = [];
      return fn({
        async $executeRawUnsafe(stmt) { sql.push(stmt); store.statements.push(stmt); return 0; },
        async $queryRawUnsafe(stmt, ...values) {
          assert.deepEqual(sql, ['SET TRANSACTION READ ONLY', 'SET LOCAL row_security = off']);
          assert.doesNotMatch(stmt, /secret|allowed_resources|allowed_scopes|SELECT\s+\*|\b(UPDATE|INSERT|DELETE)\b/i);
          store.statements.push(stmt);
          if (stmt.includes('pg_is_in_recovery')) return store.snapshot;
          if (stmt.includes('machine_access_grants')) {
            assert.deepEqual(values, [actor.clientId, actor.principalId]);
            return store.caller;
          }
          assert.deepEqual(values, [target]);
          store.reads++;
          await store.before();
          return store.rows;
        },
      });
    },
  };
  return { ...await laboratory(db, source), store };
}
const denied = (status: number, error: string) => ({ status, body: { error } });
const match = { status: 200, body: { state: 'MATCH', client_id: target, agent_id: agent } };

test('ACC-CUT-004 independent binding, mTLS, signed SERVICE and current grant', async t => {
  const { server, store, get, options, open, fault, refused, issued, phases, reviewed } = await setup();
  t.after(() => server.close());
  const plan = options.installation;
  assert.throws(() => open({ ...options, installation: { ...plan, targets: [] } }));
  assert.throws(() => open({ ...options, installation: { ...plan, targets: [...plan.targets, ...plan.targets] } }));
  assert.throws(() => open({ ...options, keys: [...options.keys, ...options.keys] }));
  // Validly shaped substitutions must reach independent review, but never
  // obtain even a prepare signature or open a database transaction.
  const flip = (v: string) => (v[0] === 'a' ? 'b' : 'a') + v.slice(1);
  const alternative = generateKeyPairSync('ed25519');
  const otherIssuer = generateKeyPairSync('rsa', { modulusLength: 2048 });
  for (const change of [
    { installation: { ...plan, programSha: flip(plan.programSha) } },
    { installation: { ...plan, epoch: plan.epoch + 1 } },
    { installation: { ...plan, targets: [{ clientId: 'mc_' + flip(target.slice(3)), agentId: agent }] } },
    { installation: { ...plan, targets: [{ clientId: target, agentId: agent + 'x' }] } },
    { installation: { ...plan, approval: flip(plan.approval) } },
    { installation: { ...plan, source: { ...source, database: source.database + '_other' } } },
    { installation: { ...plan, source: { ...source, role: source.role + '_other' } } },
    { keys: [{ kid: options.keys[0].kid, publicKey: otherIssuer.publicKey }] },
    { control: { ...options.control, authority: alternative.publicKey } },
  ]) {
    const candidate = open({ ...options, ...change });
    const before = refused.length;
    try {
      assert.throws(() => candidate.listen(), /UNAVAILABLE/);
      assert.equal(refused.length, before + 1);
      assert.equal(refused.at(-1), 'prepare');
      assert.notEqual(phases.at(-1)?.installation, reviewed);
      assert.equal(issued.size, 0);
      assert.equal(store.transactions, 0);
      assert.equal(store.statements.length, 0);
      assert.equal(store.reads, 0);
    } finally { await candidate.close(); }
  }
  // A different source signing the *right* request also cannot grant permission.
  const wrongSigner = open({ ...options, control: { ...options.control, sample(c) {
    return { disposition: 'CURRENT', signature: sign(null,
      Buffer.from(JSON.stringify([c, 'CURRENT'])), alternative.privateKey).toString('base64url') };
  } } });
  try {
    assert.throws(() => wrongSigner.listen(), /UNAVAILABLE/);
    assert.equal(store.transactions, 0);
    assert.equal(store.statements.length, 0);
    assert.equal(store.reads, 0);
  } finally { await wrongSigner.close(); }
  await server.listen();
  assert.equal(issued.size, 1);
  assert.equal(phases.at(-1)?.installation, reviewed);
  await assert.rejects(get({ peer: 'other' }));
  await assert.rejects(get({ peer: 'none' }));
  for (const invalid of ['', 'a.b.c', token({ principal_type: 'agent' }), token({ aud: ['svc-auth'] }),
    token({ iss: 'wrong' }), token({ nbf: Math.floor(Date.now() / 1000) + 90 }), token({ exp: 0 }),
    token({ token_use: 'delegated' }), token({ act: {} }), token({}, { kid: 'missing' }),
    token({}, { alg: 'none' }), token({}, {}, true), token().slice(0, -12)]) {
    assert.deepEqual(await get({ token: invalid }), denied(401, 'UNAUTHORIZED'));
  }
  for (const fields of [{ scope: 'other' }, { sub: randomUUID() }, { client_id: target }]) {
    assert.deepEqual(await get({ token: token(fields) }), denied(403, 'FORBIDDEN'));
  }
  assert.deepEqual(await get({ target: actor.clientId }), denied(403, 'FORBIDDEN'));
  fault.limited = true;
  assert.deepEqual(await get(), denied(429, 'RATE_LIMITED'));
  fault.limited = false;
  assert.equal(store.transactions, 0);
  for (const patch of [{ grantMatches: false }, { clientStatus: 'revoked' }, { principalStatus: 'disabled' },
    { serviceOnly: false }, { kind: 'agent' }, { principal: randomUUID() }]) {
    store.caller = [{ ...trusted, ...patch }];
    assert.deepEqual(await get(), denied(403, 'FORBIDDEN'));
  }
  store.caller = [trusted];
  store.snapshot = [{ ...snapshot, standby: true }];
  assert.deepEqual(await get(), denied(503, 'UNAVAILABLE'));
  assert.equal(store.reads, 0);
  store.snapshot = [snapshot];
  assert.deepEqual(await get(), match);
});

test('ACC-CUT-005 raw path, single read-only snapshot, no target expansion', async t => {
  const { server, store, get, history } = await setup();
  t.after(() => server.close());
  await server.listen();
  for (const bad of [randomUUID(), agent, 'by-external-ref', target + '/', target + '?x', target + '=',
    target.slice(1), target.slice(0, -1) + '%5F', 'MC_' + target.slice(3)]) {
    assert.deepEqual(await get({ target: bad }), denied(400, 'INVALID_REQUEST'));
  }
  for (const headers of [{ Host: 'other' }, { Authorization: ['Bearer one', 'Bearer two'] },
    { 'X-HTTP-Method-Override': 'GET' }, { 'X-Forwarded-For': 'other' }, { 'Content-Length': '1' }] as Record<string, string | string[]>[]) {
    assert.deepEqual(await get({ headers, body: headers['Content-Length'] ? 'x' : undefined }), denied(400, 'INVALID_REQUEST'));
  }
  assert.deepEqual(await get({ method: 'POST' }), denied(405, 'METHOD_NOT_ALLOWED'));
  assert.equal((await get({ method: 'HEAD' })).status, 405);
  assert.equal(store.transactions, 0);
  assert.deepEqual(await get(), match);
  assert.equal(store.transactions, 1);
  assert.equal(store.statements.length, 5);
  assert.equal(store.reads, 1);
  const audit = JSON.stringify(history);
  for (const secret of [target, agent, actor.clientId, actor.principalId, 'Bearer ', '/api/']) {
    assert.equal(audit.includes(secret), false);
  }
  assert(history.some(e => e.result === 'MATCH' && e.delivery === 'UNKNOWN'));
});

test('ACC-CUT-006 missing, mismatched, revoked, incomplete and unavailable differ', async t => {
  const { server, store, get } = await setup();
  t.after(() => server.close());
  await server.listen();
  for (const [rows, state] of [
    [[], 'ABSENT'], [[{ ...active, clientStatus: 'revoked' }], 'REVOKED'],
    [[{ ...active, principalStatus: 'disabled' }], 'PRINCIPAL_DISABLED'],
    [[{ ...active, agent: agent + 'x' }], 'MISMATCH'], [[{ ...active, clientRef: 'other' }], 'MISMATCH'],
    [[{ ...active, principalRef: 'other' }], 'MISMATCH'], [[{ ...active, kind: 'service', agent: null }], 'MISMATCH'],
  ] as const) {
    store.rows = rows;
    assert.deepEqual(await get(), { status: 200, body: { state } });
  }
  for (const broken of [null, {}, [active, active], [{ ...active, principal: null }],
    [{ ...active, clientRef: null }], [{ ...active, kind: 'unknown' }], [{ ...active, principalStatus: null }]]) {
    store.rows = broken;
    assert.deepEqual(await get(), denied(503, 'UNAVAILABLE'));
  }
  store.before = async () => { throw new Error('private database failure'); };
  assert.deepEqual(await get(), denied(503, 'UNAVAILABLE'));
});

test('ACC-CUT-004/006 revocation before release, stale proof and failed audit', async t => {
  for (const mode of ['revoke', 'stale', 'audit']) {
    const { server, get, store, fault } = await setup();
    t.after(() => server.close());
    await server.listen();
    if (mode === 'revoke') fault.onRecord = () => { fault.revoke = 'commit'; };
    if (mode === 'audit') fault.audit = true;
    if (mode === 'stale') fault.stale = true;
    assert.deepEqual(await get(), mode === 'revoke' ? denied(403, 'FORBIDDEN') : denied(503, 'UNAVAILABLE'));
    assert.equal(store.reads, mode === 'stale' ? 0 : 1);
    const count = store.reads;
    assert.deepEqual(await get(), denied(503, 'UNAVAILABLE'));
    assert.equal(store.reads, count);
    await server.close();
    await assert.rejects(get());
    assert.throws(() => server.listen());
  }
});

test('ACC-CUT-006 total deadline discards late read without retry', async t => {
  const { server, store, get, history } = await setup();
  t.after(() => server.close());
  await server.listen();
  let finish!: () => void;
  store.before = () => new Promise<void>(resolve => { finish = resolve; });
  assert.deepEqual(await get(), denied(504, 'TIMEOUT'));
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(store.reads, 1);
  assert(!history.some(event => event.result === 'MATCH'));
});
