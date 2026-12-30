import { strict as assert } from 'node:assert';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { configureKeyringEnv, generateTestKeyPair } from './_workflow-test-keys.js';


test('cold restart, monotonic expiry, reservations and clock failures', async () => {
  const { DirectWindows } = await import('../../src/lib/oauth/verified-direct-quota.js');
  let now = 0;
  const original = new DirectWindows(true, () => now);
  const reserve = (key: string) => {
    const r = original.reserve(key);
    assert(r);
    return r;
  };
  const held = Array.from({ length: 5 }, () => reserve('one'));
  assert.equal(original.reserve('one'), undefined);
  assert(original.finish(held.shift()!, 'active'));
  for (const r of held) original.finish(r);
  original.finish(reserve('one'));
  assert.equal(original.reserve('one'), undefined);
  for (let i = 1; i < 1500; i++) assert(original.finish(reserve('two'), 'active'));
  assert(!original.finish(reserve('two'), 'active'));
  const restored = new DirectWindows(false, () => now);
  assert.throws(() => restored.reserve('one'));
  now = 899999;
  assert(!restored.ready());
  assert(!original.reserve('one'));
  assert(!original.finish(reserve('two'), 'active'));
  now++;
  assert(restored.ready());
  assert(original.finish(reserve('one'), 'active'));
  now--;
  assert.throws(() => restored.ready());
  now *= 10;
  assert.throws(() => restored.ready());
});
test('verified clients share neither machine success nor human login quotas', async t => {
  const app = express();
  const host = '127.0.0.1';
  const server = createServer(app);
  server.listen(0, host);
  await once(server, 'listening');
  t.after(() => { server.close(); });
  const address = server.address();
  assert(address && typeof address === 'object');
  const { port } = address;
  const digest = () => randomBytes(32).toString('hex');
  const signing = generateTestKeyPair('private-quota');
  configureKeyringEnv({ activeKid: signing.kid, activePrivateKeyPem: signing.privateKeyPem });
  Object.assign(process.env, { AUTH_TRUST_PROXY_HOPS: '1', AUTH_HTTP_BIND_HOST: host, PORT: String(port),
    AUTH_CONTRACT_MODE: 'v1', RATE_LIMIT_MAX_REQUESTS: '16', RATE_LIMIT_LOGIN_MAX_FAILS: '16', JWT_SECRET: digest() });
  const gate = await import('../../src/lib/oauth/machine-quota.js');
  const { oauthHumanRouter } = await import('../../src/routes/oauth-human.js');
  const { createOAuthRouter } = await import('../../src/routes/oauth.js');
  const { issueV1DirectToken } = await import('../../src/lib/oauth/v1/direct.js');
  const { hashClientSecret } = await import('../../src/lib/oauth/secret.js');
  const { getV1AudienceDefinitions } = await import('../../src/lib/oauth/v1/contract.js');
  const audience = getV1AudienceDefinitions().find(a => a.scopeNamespace === 'workflow')!;
  assert(audience.acceptedPrincipalTypes.includes('agent') && audience.acceptedPrincipalTypes.includes('service'));
  assert(!audience.humanAccessEnabled);
  app.set('trust proxy', 1);
  gate.installVerifiedDirectQuota(true);
  assert.throws(() => gate.installVerifiedDirectQuota(true));
  const agent = randomUUID(), service = randomUUID();
  const secret = digest(), secretHash = hashClientSecret(secret);
  let pause = Promise.resolve();
  let reads = 0;
  app.use(express.json());
  app.use(express.urlencoded({ extended: false, verify: gate.inspectMachineForm }));
  app.use(gate.failedTokenParsing);
  app.use(gate.machineGlobal(rateLimit({ limit: 16, windowMs: 60000 })));
  app.post('/api/auth/login', rateLimit({ limit: 1, windowMs: 60000 }), (_req, res) => { res.sendStatus(204); });
  app.use('/oauth', oauthHumanRouter);
  app.use('/oauth', createOAuthRouter({
    issueV1DirectToken: params => issueV1DirectToken(params, {
      machineClient: { async findUnique() {
        reads++;
        await pause;
        const isAgent = params.clientId === agent;
        if (!isAgent && params.clientId !== service) return null;
        return { id: randomUUID(), clientId: params.clientId, machinePrincipalId: params.clientId,
          principal: { id: params.clientId, status: 'active', principalType: isAgent ? 'agent' : 'service',
            agentId: isAgent ? agent : null, ownerUserId: null },
          secretHash, status: 'active', accessGrants: [{ audienceId: audience.audienceId, version: 1,
            scopes: [audience.registeredScopes[0]], audience: { ...audience, version: 1,
              acceptedPrincipalTypes: [...audience.acceptedPrincipalTypes], registeredScopes: [...audience.registeredScopes] } }] };
      } },
    }),
  }));
  app.use(gate.failedMachineQuota);
  app.use(((e, _req, res, _next) => res.sendStatus(e.status ?? 500)) as express.ErrorRequestHandler);
  const body = new URLSearchParams({ grant_type: 'client_credentials',
    resource: audience.audienceId, scope: audience.registeredScopes[0] }).toString();
  const call = (id: string | undefined, form = body, path = '/oauth/token', extra = {}, key = secret) =>
    new Promise<number>((resolve, reject) => {
      const headers = {
        'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(form),
        ...(id ? { Authorization: 'Basic ' + Buffer.from(id + ':' + key).toString('base64') } : {}), ...extra,
      };
      const req = request({ host, port, path, method: 'POST', agent: false, headers }, res => {
        res.resume();
        if (res.statusCode === 429 && path !== '/api/auth/login' && res.headers['cache-control'] !== 'no-store') return reject(Error('cacheable limit'));
        resolve(res.statusCode!);
      });
      req.on('error', reject);
      req.end(form);
    });

  // Credential success is counted even when a later grant check fails.
  const denied = new URLSearchParams(body);
  denied.set('scope', 'missing');
  for (let i = 0; i < 6; i++) {
    const status = await call(agent, denied.toString());
    assert(status >= 400 && status < 500 && status !== 429, 'grant denial');
  }
  const encoded = body.replace('grant_type', '%67rant_type');
  assert.equal(await call(agent, encoded, '/OAuth/Token/?a=1'), 200);
  assert.equal(await call(service), 200);
  for (let i = 7; i < 1500; i++) assert.equal(await call(agent, body, i < 30 ? '/OAuth/Token/' : '/oauth/token'), 200);
  assert.equal(await call(agent, encoded, '/OAuth/Token/'), 429);
  assert.equal(await call(service), 200);

  const { AUTH_PUBLIC_ORIGIN } = await import('../../src/lib/oauth/v1/browser-login.js');
  const edge = { Host: new URL(AUTH_PUBLIC_ORIGIN).host, 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '192.0.2.3' };
  const other = { ...edge, 'X-Forwarded-For': '192.0.2.4' };
  // Hold the native lookup. All four reservations and the bounded queue
  // must be shared even when the caller changes clients.
  let resume!: () => void;
  pause = new Promise(resolve => { resume = resolve; });
  t.after(() => resume());
  const batch = Array.from({ length: 8 }, () => call(service, body, '/oauth/token', edge));
  for (let i = 0; i < 80 && gate.verifiedDirectState()?.waiting !== 4; i++) await delay(5);
  assert.deepEqual(gate.verifiedDirectState(), { ready: true, inFlight: 4, waiting: 4 });
  assert.equal(await call(service, body, '/oauth/token', other), 503);
  resume();
  assert.deepEqual(await Promise.all(batch), Array(8).fill(200));
  assert.deepEqual(gate.verifiedDirectState(), { ready: true, inFlight: 0, waiting: 0 });
  // Unauthenticated failures consume one IP budget. A client cannot buy
  // additional tries by changing the id, grant encoding or declared target.
  assert.equal(await call(undefined, 'grant_type=client_credentials'), 400);
  const failed = [
    await call(undefined),
    await call(agent, body + '&client_id=other'),
    await call(randomUUID()),
    await call(service, body, '/oauth/token', {}, digest()),
  ];
  assert(failed.every(status => status >= 400 && status < 500 && status !== 429));
  const before = reads;
  assert.equal(await call(service), 429);
  assert.equal(await call(agent, encoded, '/OAuth/Token/', { 'X-Forwarded-For': '192.0.2.10' }), 429);
  assert.equal(reads, before);
  assert.equal(await call(service, body, '/oauth/token', edge), 200);
  // The failed machine credential window never gates other grants or users.
  assert.notEqual(await call(undefined, 'grant_type=authorization_code'), 429);
  assert.equal(await call(undefined, '', '/api/auth/login'), 204);
  assert.equal(await call(undefined, '', '/api/auth/login'), 429);
  const broken = { ...edge, 'X-Forwarded-For': '192.0.2.7', 'Content-Type': 'application/json' };
  for (let i = 0; i < 16; i++) assert.equal(await call(undefined, '{', '/OAuth/Token/', broken), 500);
  assert.equal(await call(undefined, '{', '/OAuth/Token/', broken), 429);
});
