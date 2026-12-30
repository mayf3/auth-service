import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, request } from 'node:http';
import test from 'node:test';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { configureKeyringEnv, generateTestKeyPair } from './_workflow-test-keys.js';

test('direct machine quota needs both verified transport and native credentials', async t => {
  const app = express();
  const server = createServer(app);
  const host = '127.0.0.1';
  server.listen(0, host);
  await once(server, 'listening');
  t.after(() => { server.close(); });
  const address = server.address();
  assert(address && typeof address !== 'string');
  const { port } = address;
  const signing = generateTestKeyPair('quota-test');
  configureKeyringEnv({ activeKid: signing.kid, activePrivateKeyPem: signing.privateKeyPem });
  Object.assign(process.env, { AUTH_TRUST_PROXY_HOPS: '1', PORT: String(port), AUTH_HTTP_BIND_HOST: host,
    AUTH_CONTRACT_MODE: 'v1', RATE_LIMIT_MAX_REQUESTS: '3', RATE_LIMIT_LOGIN_MAX_FAILS: '2',
    JWT_SECRET: randomBytes(32).toString('hex') });
  const gate = await import('../../src/lib/oauth/machine-quota.js');
  const { createOAuthRouter } = await import('../../src/routes/oauth.js');
  const { issueV1DirectToken } = await import('../../src/lib/oauth/v1/direct.js');
  const { hashClientSecret } = await import('../../src/lib/oauth/secret.js');
  const { getV1AudienceDefinitions } = await import('../../src/lib/oauth/v1/contract.js');
  const audience = getV1AudienceDefinitions().find(a => a.status === 'active' && a.acceptedPrincipalTypes.includes('service') && a.registeredScopes.length > 0)!;
  const proof = { generation: 1, listenAddress: host, listenPort: port, privateHost: host + ':' + port,
    publicHost: 'edge.invalid', edgeSha256: randomBytes(32).toString('hex'),
    expiresAt: Math.floor(Date.now()/1000) + 300, onlyIngress: true, fixedHost: true,
    singleHop: true, loopbackOnly: true } as const;
  let trusted = true;
  const retire = gate.installMachineIngress(proof, () => trusted ? proof : undefined);
  t.after(retire);
  const clients = [randomUUID(), randomUUID()];
  const secret = randomBytes(32).toString('base64url');
  const secretHash = hashClientSecret(secret);
  const principalId = randomUUID();
  const fields = new URLSearchParams({ grant_type: 'client_credentials',
    resource: audience.audienceId, scope: audience.registeredScopes[0] }).toString();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(express.urlencoded({ extended: false, verify: gate.inspectMachineForm }));
  app.use(gate.failedTokenParsing);
  app.use(gate.machineGlobal(rateLimit({ limit: 3, windowMs: 60000 })));
  app.use('/oauth', createOAuthRouter({
    issueV1DirectToken: params => issueV1DirectToken(params, {
      machineClient: { async findUnique() {
        if (!clients.some(c => c === params.clientId)) return null;
        return { id: randomUUID(), clientId: params.clientId, machinePrincipalId: principalId,
          principal: { id: principalId, status: 'active', principalType: 'service', agentId: null, ownerUserId: null },
          secretHash, status: 'active', accessGrants: [{ audienceId: audience.audienceId, version: 1,
            scopes: [audience.registeredScopes[0]], audience: { ...audience, version: 1,
              acceptedPrincipalTypes: [...audience.acceptedPrincipalTypes], registeredScopes: [...audience.registeredScopes] } }] };
      } },
    }),
  }));
  app.get('/probe', (_req, res) => res.sendStatus(204));
  app.use(gate.failedMachineQuota);
  app.use(((error, _req, res, _next) => res.sendStatus(error.status ?? 500)) as express.ErrorRequestHandler);
  function call(clientId: string, extra = {}, password = secret, payload = fields) {
    return new Promise<number>((resolve, reject) => {
      const req = request({ host, port, path: '/oauth/token', method: 'POST', agent: false, headers: {
        'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(payload),
        Authorization: 'Basic ' + Buffer.from(clientId + ':' + password).toString('base64'), ...extra,
      } }, res => { res.resume(); resolve(res.statusCode!); });
      req.on('error', reject);
      req.end(payload);
    });
  }
  const edge = { Host: proof.publicHost, 'X-Forwarded-For': '192.0.2.1' };
  const [a,b] = clients;
  assert.deepEqual(await Promise.all([call(a, edge), call(b, edge)]), [200,200]);
  assert.equal(await call(a, edge), 429);
  assert.equal(await call(a, { ...edge, 'X-Forwarded-For': '192.0.2.2' }), 200);
  const bad = { ...edge, 'X-Forwarded-For': '192.0.2.5' };
  assert.equal(await call(a, { ...bad, 'Content-Type': 'application/json' }, secret, '{bad'), 500);
  assert.equal(await call(a, bad, secret, 'x'.repeat(110000)), 500);
  assert.equal(await call(a, bad), 429);
  // A separate endpoint observes the same source's global budget.
  assert.equal(await new Promise<number>((resolve, reject) => {
    const probe = request({ host, port, path: '/probe', agent: false, headers: bad },
      res => { res.resume(); resolve(res.statusCode!); });
    probe.on('error', reject);
    probe.end();
  }), 429);
  assert.equal(await call(a, {}, randomUUID()), 401);
  assert.equal(await call(a, { Host: proof.publicHost }), 200);
  assert.equal(await call(a, { 'X-Forwarded-For': '192.0.2.3' }), 429);
  assert.deepEqual((await Promise.all([call(a), call(a), call(a), call(b)])).sort(), [200,200,200,429]);
  // Expired evidence cannot refresh a depleted loopback quota by presenting
  // the former edge headers. Restoring the old proof cannot revive it.
  trusted = false;
  const previousEdge = { ...edge, 'X-Forwarded-For': '192.0.2.4' };
  assert.equal(await call(b, previousEdge), 429);
  trusted = true;
  assert.equal(await call(b, previousEdge), 429);
  assert.equal(await call(b), 429);
  const next = { ...proof, generation: 2 };
  const revoke = gate.installMachineIngress(next, () => next);
  assert.equal(await call(b, previousEdge), 200);
  revoke();
  assert.equal(await call(b, previousEdge), 429);
});
