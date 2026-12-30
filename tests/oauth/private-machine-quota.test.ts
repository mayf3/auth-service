import { strict as assert } from 'node:assert';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { configureKeyringEnv, generateTestKeyPair } from './_workflow-test-keys.js';

test('exclusive ingress verifies closure, bounds waiting and cancels on revocation', async t => {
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
  Object.assign(process.env, { AUTH_TRUST_PROXY_HOPS: '0', AUTH_HTTP_BIND_HOST: host, PORT: String(port),
    AUTH_CONTRACT_MODE: 'v1', RATE_LIMIT_MAX_REQUESTS: '16', RATE_LIMIT_LOGIN_MAX_FAILS: '8', JWT_SECRET: digest() });
  const gate = await import('../../src/lib/oauth/machine-quota.js');
  const { createOAuthRouter } = await import('../../src/routes/oauth.js');
  const { issueV1DirectToken } = await import('../../src/lib/oauth/v1/direct.js');
  const { hashClientSecret } = await import('../../src/lib/oauth/secret.js');
  const { getV1AudienceDefinitions } = await import('../../src/lib/oauth/v1/contract.js');
  const audience = getV1AudienceDefinitions().find(a => a.scopeNamespace === 'workflow')!;
  assert(audience.acceptedPrincipalTypes.includes('agent') && audience.acceptedPrincipalTypes.includes('service'));
  assert(!audience.humanAccessEnabled);
  const base = { generation: 1, listenAddress: host, listenPort: port, privateHost: host + ':' + port,
    expiresAt: Math.floor(Date.now()/1000) + 300, loopbackOnly: true } as const;
  const proof = { ...base, inventorySha256: digest(), closureSha256: digest(), approvalSha256: digest(),
    rollbackSha256: digest(), exclusive: true, noInFlight: true, ingressStopped: true,
    restartBlocked: true, otherPathsExcluded: true } as const;
  const publicProof = { ...base, publicHost: 'edge.invalid', onlyIngress: true,
    edgeSha256: digest(), fixedHost: true, singleHop: true } as const;
  assert.throws(() => gate.installMachineIngress(publicProof, () => publicProof));
  assert.throws(() => gate.installPrivateMachineIngress({ ...proof, expiresAt: 1 }, () => proof));
  assert.throws(() => gate.installPrivateMachineIngress({ ...proof, closureSha256: '0'.repeat(64) }, () => proof));
  assert.throws(() => gate.installPrivateMachineIngress(proof, () => undefined));
  let live = { ...proof, generation: 2 };
  const revoke = gate.installPrivateMachineIngress(live, () => live);
  assert.throws(() => gate.installMachineIngress(publicProof, () => publicProof));

  const agent = randomUUID(), service = randomUUID();
  const secret = digest(), secretHash = hashClientSecret(secret);
  let pause = Promise.resolve();
  let reads = 0;
  app.use(express.urlencoded({ extended: false, verify: gate.inspectMachineForm }));
  app.use(gate.machineGlobal(rateLimit({ limit: 16, windowMs: 60000 })));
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
  function call(clientId: string, extra = {}) {
    return new Promise<number>((resolve, reject) => {
      const req = request({ host, port, path: '/oauth/token', method: 'POST', agent: false, headers: {
        'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body),
        Authorization: 'Basic ' + Buffer.from(clientId + ':' + secret).toString('base64'), ...extra,
      } }, res => { res.resume(); resolve(res.statusCode!); });
      req.on('error', reject);
      req.end(body);
    });
  }
  const batch = () => Promise.all(Array.from({ length: 8 }, () => call(service)));
  async function full() {
    for (let n = 0; n < 100 && gate.machineIngressState().waiting !== 4; n++) await delay(3);
    assert.deepEqual(gate.machineIngressState(), { active: true, inFlight: 4, waiting: 4 });
  }
  let resume!: () => void;
  t.after(() => { resume(); revoke(); });
  pause = new Promise(resolve => { resume = resolve; });
  const first = batch();
  await full();
  assert.equal(reads, 4);
  assert.equal(await call(service), 503);
  resume();
  assert.deepEqual(await first, Array(8).fill(200));
  assert.equal(await call(service), 429);
  assert.equal(await call(agent), 200);

  pause = new Promise(resolve => { resume = resolve; });
  const held = Promise.all(Array.from({ length: 4 }, () => call(agent)));
  const before = reads;
  assert.equal(await call(agent), 503);
  assert.equal(reads, before + 4);
  resume();
  assert.deepEqual(await held, Array(4).fill(200));

  pause = new Promise(resolve => { resume = resolve; });
  const pending = batch();
  await full();
  const started = reads;
  revoke();
  assert.throws(() => gate.installPrivateMachineIngress({ ...proof, generation: 3 }, () => proof));
  resume();
  assert((await pending).every(status => status !== 200));
  assert.equal(reads, started);
  assert.deepEqual(gate.machineIngressState(), { active: false, inFlight: 0, waiting: 0 });
  live = { ...proof, generation: 3 };
  const retire = gate.installPrivateMachineIngress(live, () => live);
  t.after(retire);
  // Invented forwarding identities cannot select another source or client bucket.
  for (const header of ['X-Forwarded-For', 'Forwarded', 'X-Real-IP']) {
    assert.equal(await call(agent, { [header]: '192.0.2.8' }), 429);
  }
  assert.equal(await call(agent), 200);
  live = { ...live, inventorySha256: digest() };
  assert.equal(await call(agent), 429);
  assert(!gate.machineIngressState().active);
});
