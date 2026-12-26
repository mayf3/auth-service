import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import test from 'node:test';
import { getV1AudienceDefinitions } from '../../src/lib/oauth/v1/contract.js';
import { generateClientSecret, hashClientSecret } from '../../src/lib/oauth/secret.js';
import { trace } from '../../src/lib/oauth/v1/trace-fence.js';
import { planTraceChange, type Deployment } from '../../src/lib/oauth/v1/trace-migration.js';
import { auditMigration, bootstrapApproval, change, provision } from '../../tests/isolated/trace-provision.js';
import { lab } from '../../tests/isolated/trace-lab.js';
import { startIssuer } from '../../tests/isolated/trace-listeners.js';

test('ACC-AWTA-002/009: isolated real TLS direct issuer for both machine profiles', { timeout: 120000 }, async t => {
  const owned = lab();
  const prior = console.warn;
  const logs: string[] = [];
  console.warn = (...output) => { logs.push(String(output)); };
  let issuer: Awaited<ReturnType<typeof startIssuer>> | undefined;
  try {
    const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const env: Deployment = { source, tenantId: 'test', environmentId: 'scopes',
      database: await owned.setup(), identify: tx => owned.identity(tx, 'wti_writer') };
    const keys = owned.credentials();
    Object.assign(process.env, { NODE_ENV: 'test', JWT_SECRET: randomBytes(32).toString('hex'),
      JWT_PRIVATE_KEY_FILE: owned.file('issuer.key'), JWT_KID: keys.kid, JWT_ISSUER: 'auth-service',
      DATABASE_URL: owned.readerUrl, AUTH_CONTRACT_MODE: 'v1', RATE_LIMIT_LOGIN_MAX_FAILS: '200' });
    const { reader, inspector } = await provision(owned, env, () => !issuer);
    const service = { clientId: 'mc_' + randomBytes(18).toString('base64url'), secret: generateClientSecret() };
    const created = await owned.node.machineClient.create({ data: {
      principal: { create: { principalType: 'service' } }, allowedResources: [], allowedScopes: [],
      clientId: service.clientId, secretHash: hashClientSecret(service.secret),
    } });
    const all = getV1AudienceDefinitions().find(row => row.audienceId === trace)!.registeredScopes;
    assert.equal(all.length, 5);
    for (const subject of [reader, service]) {
      const plan = await planTraceChange(owned.node, env,
        change(env, subject === reader ? 'REPLACE' : 'CREATE', subject.clientId, [...all]));
      await auditMigration(owned, env, plan, bootstrapApproval(owned, plan, () => !issuer));
    }
    issuer = await startIssuer(owned);
    const ca = fs.readFileSync(owned.file('ca.pem'));
    const origin = issuer.origin;
    const { verifyV1DirectMachineToken } = await import('../../src/lib/oauth/v1/signer.js');
    const request = async (subject: typeof service, scope: string, extra = '', path = '/oauth/token',
      headers: Record<string, string> = {}, trust = ca) => {
      const body = new URLSearchParams({ grant_type: 'client_credentials', scope, resource: trace }) + extra;
      return new Promise<{ status: number; data: any; noStore: boolean }>((resolve, reject) => {
        const req = https.request(origin + path, { method: 'POST', ca: trust, headers: {
          authorization: 'Basic ' + Buffer.from(subject.clientId + ':' + subject.secret).toString('base64'),
          'content-type': 'application/x-www-form-urlencoded', ...headers,
        } }, res => {
          let bytes = '';
          res.on('data', chunk => { bytes += chunk; });
          res.on('end', () => {
            try {
              resolve({ status: res.statusCode!, data: JSON.parse(bytes),
                noStore: res.headers['cache-control'] === 'no-store' && res.headers.pragma === 'no-cache' });
            } catch { reject(new Error('Unknown response shape')); }
          });
        });
        req.on('error', reject);
        req.end(body);
      });
    };
    const issued = new Set<string>();
    for (const [type, subject] of [['agent', reader], ['service', service]] as const) {
      await t.test(type + ' accepts exactly 31 nonempty subsets, no business claims and no downscope', async () => {
        for (let bits = 1; bits < 32; bits++) {
          const picked = all.filter((_, n) => (bits & 1 << n) !== 0);
          const response = await request(subject, [...picked].reverse().join(' '));
          assert.equal(response.status, 200);
          assert.ok(response.noStore);
          assert.deepEqual(Object.keys(response.data).sort(), ['access_token', 'expires_in', 'scope', 'token_type']);
          assert.equal(response.data.scope, picked.join(' '));
          assert.equal(response.data.token_type, 'Bearer');
          assert.equal(response.data.expires_in, 600);
          const token = response.data.access_token;
          const claims = verifyV1DirectMachineToken(token, trace);
          assert.deepEqual(Object.keys(claims).sort(), ['iss','sub','aud','principal_type','client_id','token_use',
            'type','version','scope','jti','iat','nbf','exp',...(type === 'agent' ? ['agent_id'] : [])].sort());
          assert.equal(claims.sub, type === 'agent' ? reader.principalId : created.machinePrincipalId);
          assert.equal(claims.client_id, subject.clientId);
          assert.equal(claims.scope, response.data.scope);
          assert.equal(claims.agent_id, type === 'agent' ? reader.agentId : undefined);
          assert.equal(claims.principal_type, type);
          assert.equal(claims.nbf, claims.iat);
          assert.equal(claims.exp - claims.iat, 600);
          issued.add(claims.jti);
          assert.throws(() => verifyV1DirectMachineToken(token, trace, claims.exp + 61));
          assert.throws(() => verifyV1DirectMachineToken(token, 'svc-workflow'));
          const parts = token.split('.');
          parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
          assert.throws(() => verifyV1DirectMachineToken(parts.join('.'), trace));
          assert.ok(!logs.join('').includes(token));
        }
      });
    }
    assert.equal(issued.size, 62);
    await t.test('non-canonical, delegated, wrong-purpose and proxy inputs fail closed', async () => {
      const valid = 'trace.inspect';
      const cases = [
        ...['', '*', 'Trace.inspect', 'trace.other', 'workflow.read', 'trace.inspect trace.inspect',
          ' trace.inspect', 'trace.inspect ', 'trace.inspect  trace.export'].map(scope => request(reader, scope)),
        request(inspector, 'trace.payload.read'), request(reader, valid, '&scope=trace.inspect'),
        request(reader, valid, '&workflowInstanceId=unknown'), request(reader, valid, '&__proto__=empty'),
        request(reader, valid, '', '/oauth/token?q='), request(reader, valid, '', '/oauth/token', { forwarded: 'for=test' }),
        request({ clientId: reader.clientId, secret: generateClientSecret() }, valid),
      ];
      for (const r of await Promise.all(cases)) assert.ok(r.status >= 400 && !r.data.access_token && r.noStore);
      await assert.rejects(request(reader, valid, '', '/oauth/token', {}, Buffer.alloc(0)));
      for (const client of [reader, service, inspector]) assert.ok(!logs.join('').includes(client.secret));
      const { issueV1DirectToken } = await import('../../src/lib/oauth/v1/direct.js');
      await assert.rejects(issueV1DirectToken({
        resource: trace, scope: valid, clientId: reader.clientId, clientSecret: reader.secret,
      }), { category: 'trace_channel_closed' });
    });
  } finally {
    console.warn = prior;
    await issuer?.close();
    await owned.close();
  }
});
