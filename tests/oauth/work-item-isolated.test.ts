import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync, fork } from 'node:child_process';
import { randomUUID, randomBytes, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { request } from 'node:https';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { configureKeyringEnv, generateTestKeyPair } from './_workflow-test-keys.js';
import { hash, type Grant, type WorkItemEvidence } from '../../src/lib/oauth/v1/work-item-evidence.js';

const id = randomUUID;
const entropy = () => randomBytes(32).toString('hex');

type ServerOptions = Parameters<typeof import('../../src/routes/work-item.js').createWorkItemServer>[0];
type Peer = {
  policy: Omit<ServerOptions, 'evidence'>;
  option: Grant['option'];
  login: Awaited<ReturnType<WorkItemEvidence['login']>>;
  interaction: Awaited<ReturnType<WorkItemEvidence['interaction']>>;
};

// A second process shares only the fixture database and test input, never a
// process-local cache or transaction. Each launch serves a fresh TLS context.
if (process.env.HWI_ISOLATED_PG === '1' && process.env.HWI_TEST_PEER === '1' && process.send) {
  process.once('message', async ({ policy, option, login, interaction }: Peer) => {
    const { createWorkItemServer } = await import('../../src/routes/work-item.js');
    const server = createWorkItemServer({ ...policy, evidence: {
      async withGrant(q, issue) { await issue({ ...q, allowed: true, grant_epoch: 1, expiresAt: policy.expiresAt, option }); },
      async login() { return login; },
      async interaction() { return interaction; },
      async material() { throw new Error('unexpected material lookup'); },
    } });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address === 'object');
    process.send!(address.port);
  });
  process.once('disconnect', () => process.exit());
} else
// Opt in only inside a disposable, Unix-only PG fixture with the schema and
// confirmation indexes applied. Never accept an ambient connection string.
test('isolated PKCE -> pinned mTLS -> attestation and one durable confirmation', {
  skip: process.env.HWI_ISOLATED_PG !== '1',
}, async t => {
  const { PGHOST: dir, PGUSER: user, PGPORT: tag } = process.env;
  assert(dir && user && tag && /^\/[\w/.-]+$/.test(dir) && /^\w+$/.test(user) && /^\d+$/.test(tag));
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert(statSync(join(dir, '.s.PGSQL.' + tag)).isSocket());
  process.env.DATABASE_URL = 'postgresql://' + user + '@fixture.invalid:' + tag
    + '/postgres?sslmode=disable&host=' + encodeURIComponent(dir);
  process.env.JWT_SECRET = entropy();
  process.env.AUTH_CONTRACT_MODE = 'v1';
  const signing = generateTestKeyPair('hwi-isolated');
  configureKeyringEnv({ activeKid: signing.kid, activePrivateKeyPem: signing.privateKeyPem });
  const { prisma } = await import('../../src/lib/prisma.js');
  t.after(() => prisma.$disconnect());
  const check = await prisma.$queryRaw<{ isolated: boolean }[]>`
    SELECT inet_server_addr() IS NULL AND current_setting('listen_addresses')='' AS isolated`;
  assert.equal(check[0]?.isolated, true);

  const cwd = mkdtempSync(join(tmpdir(), 'tls-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const run = (...args: string[]) => execFileSync('openssl', args, { cwd, stdio: 'ignore' });
  const loadPem = (name: string) => readFileSync(join(cwd, name));
  run('req','-x509','-newkey','rsa:2048','-nodes','-keyout','ca.key','-out','ca.crt',
    '-subj','/CN=fixture','-days','1','-addext','basicConstraints=critical,CA:TRUE');
  function identity(name: string) {
    run('req','-newkey','rsa:2048','-nodes','-keyout',name+'.key','-out',name+'.csr',
      '-subj','/CN='+name,'-addext','subjectAltName=IP:127.0.0.1');
    run('x509','-req','-in',name+'.csr','-CA','ca.crt','-CAkey','ca.key','-CAcreateserial',
      '-days','1','-copy_extensions','copy','-out',name+'.crt');
    return { key: loadPem(name+'.key'), cert: loadPem(name+'.crt'), ca: loadPem('ca.crt') };
  }
  const tls = identity('server');
  const client = identity('client');
  const { createWorkItemServer } = await import('../../src/routes/work-item.js');
  const { getV1AudienceDefinitions } = await import('../../src/lib/oauth/v1/contract.js');
  const { hashClientSecret } = await import('../../src/lib/oauth/secret.js');
  const { beginV1Authorization, completeV1Authorization, exchangeV1AuthorizationCode } =
    await import('../../src/lib/oauth/v1/human-login.js');
  const { pkceS256 } = await import('../../src/lib/oauth/v1/credentials.js');
  const audience = getV1AudienceDefinitions().find(a => a.humanAccessEnabled && a.status === 'active')!;
  const loginAudience = audience.audienceId;
  const clientId = id(), domainId = id(), state = entropy(), clientSecret = entropy();
  const redirectUri = 'https://fixture.invalid/callback';
  const password = entropy(), email = id() + '@example.invalid';
  const actor = await prisma.user.create({ data: { name: id(), email, password: bcrypt.hashSync(password, 4) } });
  await prisma.authAudience.create({ data: { ...audience, acceptedPrincipalTypes: [...audience.acceptedPrincipalTypes],
    registeredScopes: [...audience.registeredScopes] } });
  await prisma.humanClient.create({ data: { clientId, clientType: 'confidential_web',
    clientAuthenticationMethod: 'client_secret_basic', credentialVerifier: hashClientSecret(clientSecret),
    redirectUris: { create: { redirectUri } }, audienceGrants: { create: { audienceId: loginAudience } } } });

  const expiresAt = Math.floor(Date.now()/1000) + 180;
  const option = { activationId: id(), instanceId: id(), definitionVersionId: id(), visitId: id(),
    stateVersion: 1, transitionId: id(), effect: 'ADVANCE' as const, entityId: null, revision: null,
    sha256: null, submissionDigest: null, questionSha256: entropy() };
  const body = { domainId, activationId: option.activationId, transitionId: option.transitionId,
    expectedStateVersion: 1, materialLockId: null, interactionRef: id(),
    action_digest: hash(JSON.stringify(['hwi/1',domainId,actor.id,'1',option.instanceId,
      option.definitionVersionId,option.visitId,option.activationId,'1',option.transitionId,
      option.effect,null,null,null,null])) };
  const challenge = entropy();
  let allowed = true, loginRef = '', command = id();
  const evidence = {
    async withGrant(q, issue) {
      if (allowed) await issue({ ...q, allowed: true, grant_epoch: 1, expiresAt, option });
    },
    async login() { return { loginRef, stateSha256: hash(state), sessionBound: true, expiresAt }; },
    async interaction() {
      const { activationId, transitionId, expectedStateVersion, interactionRef, action_digest } = body;
      return { loginRef, activationId, transitionId, expectedStateVersion, interactionRef, action_digest,
        challenge, questionSha256: option.questionSha256, explicit: true, sameOrigin: true,
        csrfVerified: true, idempotencyKey: command, expiresAt };
    },
    async material() { throw new Error('unexpected material lookup'); },
  } satisfies WorkItemEvidence;
  const policy = { tls, clientId, domainId, submit: true, loginAudience, expiresAt,
    clientCertSha256: hash(new X509Certificate(client.cert).raw) };
  const server = createWorkItemServer({ ...policy, evidence });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); });
  const address = server.address();
  assert(address && typeof address === 'object');
  const endpoint = address.port;
  const codeVerifier = entropy();
  const auth = await beginV1Authorization({ clientId, redirectUri, audience: loginAudience,
    state, codeChallenge: pkceS256(codeVerifier), codeChallengeMethod: 'S256' });
  loginRef = auth.authorization_transaction_id;
  const result = await completeV1Authorization({ authorizationTransactionId: loginRef, email, password });
  assert.equal(result.state, state);
  await exchangeV1AuthorizationCode({ code: result.code, clientId, redirectUri, codeVerifier,
    clientAuth: { clientId, clientSecret }, requestId: id() });

  function post(submit: boolean, extra = {}, data = JSON.stringify(submit ? body : { domainId }), peer = client, destination = endpoint) {
    return new Promise<{ status: number; body: any }>((resolve, reject) => {
      const call = request({ ...peer, host: '127.0.0.1', port: destination, method: 'POST', agent: false,
        path: submit ? '/work-item/confirmations' : '/work-item/attestations',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data),
          'X-HWI-Login-Ref': loginRef, ...(submit ? { 'Idempotency-Key': command } : {}), ...extra } }, res => {
        let text = '';
        res.on('data', chunk => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode!, body: JSON.parse(text) }));
      });
      call.on('error', reject);
      call.end(data);
    });
  }
  const verify = (token: string) => jwt.verify(token, signing.publicKey, { algorithms: ['RS256'] }) as jwt.JwtPayload;
  assert.equal((await post(false, {}, undefined, tls)).status, 401);
  assert.equal((await post(false, { 'X-Forwarded-For': 'invalid' })).status, 400);
  assert.equal((await post(false, { Authorization: 'invalid' })).status, 400);
  assert.equal((await post(false, {}, '{"domainId":"x","domainId":"'+domainId+'"}')).status, 400);
  const first = await post(false);
  assert.equal(first.status, 200);
  const read = verify(first.body.work_item_attestation);
  assert.equal(read.scope, 'workflow.work_item.read');
  assert.equal(read.type, 'work_item_attestation');
  assert.equal(read.version, 'hwi/1');
  assert.equal(read.sub, actor.id);
  assert(!first.body.work_item_confirmation);
  option.stateVersion++;
  assert.equal((await post(true)).status, 409);
  option.stateVersion--;
  assert.equal((await post(true, {}, JSON.stringify({ ...body, materialLockId: id() }))).status, 409);
  async function withPeer<T>(run: (destination: number) => Promise<T>) {
    const child = fork(new URL(import.meta.url), [], {
      execArgv: ['--import','tsx'], serialization: 'advanced', env: { ...process.env, HWI_TEST_PEER: '1' },
    });
    try {
      const port = Promise.race([once(child, 'message'), once(child, 'exit').then(() => {
        throw new Error('peer failed');
      })]);
      child.send({ policy, option, login: await evidence.login(), interaction: await evidence.interaction() });
      const [destination] = await port;
      return await run(destination);
    } finally {
      if (child.connected) child.disconnect();
    }
  }
  const remotePost = (destination: number) => post(true, {}, undefined, client, destination);
  const both = await withPeer(destination => Promise.all([remotePost(destination), post(true)]));
  assert.equal(both.filter(r => r.status === 200).length, 1);
  const receipt = both.find(r => r.status === 200)!.body;
  const signed = verify(receipt.work_item_confirmation);
  assert.equal(signed.action_digest, body.action_digest);
  assert.equal(signed.idempotency_key, command);
  assert.equal(signed.nbf, signed.iat);
  assert(signed.exp! - signed.iat! <= 60);
  assert.equal(verify(receipt.work_item_attestation).scope, 'workflow.work_item.read workflow.work_item.submit');
  assert.equal((await withPeer(remotePost)).status, 409);
  command = id();
  assert.equal((await post(true)).status, 409);
  assert.equal(await prisma.authSecurityAudit.count({ where: { eventType: 'hwi.confirm' } }), 1);
  allowed = false;
  assert.equal((await post(false)).status, 403);
  allowed = true;
  await prisma.humanSession.updateMany({ where: { userId: actor.id }, data: { status: 'revoked' } });
  assert.equal((await post(false)).status, 403);
});
