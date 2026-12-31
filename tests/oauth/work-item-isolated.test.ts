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
  const { getV1AudienceDefinitions, getV1RuntimeSnapshot } = await import('../../src/lib/oauth/v1/contract.js');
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
  let challenge = entropy();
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
  const codeVerifier = entropy();
  const verify = (token: string) => jwt.verify(token, signing.publicKey, { algorithms: ['RS256'] }) as jwt.JwtPayload;
  let endpoint = 0;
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
  if (getV1RuntimeSnapshot().contractVersion === '1.12.0') {
    // The legacy assembly is limited to the dedicated profile.
    assert.throws(() => createWorkItemServer({ ...policy, evidence }));
  } else {
    const server = createWorkItemServer({ ...policy, evidence });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => { server.close(); });
    const address = server.address();
    assert(address && typeof address === 'object');
    endpoint = address.port;
    const auth = await beginV1Authorization({ clientId, redirectUri, audience: loginAudience,
      state, codeChallenge: pkceS256(codeVerifier), codeChallengeMethod: 'S256' });
    loginRef = auth.authorization_transaction_id;
    const result = await completeV1Authorization({ authorizationTransactionId: loginRef, email, password });
    assert.equal(result.state, state);
    await exchangeV1AuthorizationCode({ code: result.code, clientId, redirectUri, codeVerifier,
      clientAuth: { clientId, clientSecret }, requestId: id() });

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
    await prisma.humanSession.updateMany({ where: { userId: actor.id }, data: { status: 'revoked', revokedAt: new Date(), revocationReason: 'test' } });
    assert.equal((await post(false)).status, 403);
    const closed = once(server, 'close');
    server.close();
    await closed;
  }
  const { createPairedWorkItemServer } = await import('../../src/routes/work-item.js');
  const { createWorkItemLoginServer } = await import('../../src/routes/work-item-login.js');
  const { administerWorkItemClient } = await import('../../src/lib/oauth/v1/work-item-client.js');
  const recipient = getV1AudienceDefinitions().find(a => a.scopeNamespace === 'workflow')!;
  await prisma.authAudience.create({ data: { ...recipient, acceptedPrincipalTypes: [...recipient.acceptedPrincipalTypes],
    registeredScopes: [...recipient.registeredScopes] } });
  const loginOrigin = 'https://127.0.0.1';
  const paired = { clientId: id(), domainId, submit: true, expiresAt, clientCertSha256: policy.clientCertSha256,
    loginOrigin, redirectUri: 'https://fixture.invalid/paired' };
  const passwordProof = entropy();
  const who = { database: 'postgres', operator: user };
  const register = { ...who, id: id(), action: 'register', approval: entropy(), policy: paired,
    credentialVerifier: hashClientSecret(passwordProof) };
  async function apply(op: object) {
    const bytes = Buffer.from(JSON.stringify(op));
    return administerWorkItemClient(bytes, hash(bytes));
  }
  if (getV1RuntimeSnapshot().contractVersion === '1.12.0') {
    // A cached identity cannot stand in for the actual installed projection.
    const initial = process.cwd();
    try {
      process.chdir(cwd);
      await assert.rejects(apply(register), { status: 503 });
    } finally { process.chdir(initial); }
  }
  assert.equal((await apply(register)).replay, false);
  assert.equal((await apply(register)).replay, true);
  await assert.rejects(apply({ ...register, id: id() }));
  const remote = createPairedWorkItemServer({ ...paired, tls, evidence });
  const ui = createWorkItemLoginServer(paired, { key: tls.key, cert: tls.cert });
  t.after(() => { remote.close(); ui.close(); });
  async function open(listener: typeof remote) {
    listener.listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const a = listener.address();
    assert(a && typeof a !== 'string');
    return a.port;
  }
  let transport = await open(remote);
  const browser = await open(ui);
  const secretHeader = 'Basic ' + Buffer.from(paired.clientId + ':' + passwordProof).toString('base64');
  function send(destination: number, path: string, data?: object, headers = {}) {
    return new Promise<{ status: number; text: string; cookie?: string; location?: string; referrer?: string | string[] }>((resolve, reject) => {
      const secure = destination === transport;
      const payload = data ? secure ? JSON.stringify(data) : new URLSearchParams(data as Record<string, string>).toString() : '';
      const req = request({ ...(secure ? client : { ca: client.ca }), agent: false, host: '127.0.0.1',
        port: destination, path, method: data ? 'POST' : 'GET', headers: { Host: '127.0.0.1',
          ...(data ? { 'Content-Type': secure ? 'application/json' : 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(payload) } : {}), ...headers } }, res => {
        let text = '';
        res.on('data', chunk => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode!, text, cookie: res.headers['set-cookie']?.[0].split(';')[0],
          location: res.headers.location, referrer: res.headers['referrer-policy'] }));
      });
      req.on('error', reject);
      req.end(payload);
    });
  }
  const start = await send(transport, '/work-item/login/begin', { state, codeChallenge: pkceS256(codeVerifier) });
  assert.equal(start.status, 200);
  const transaction = JSON.parse(start.text).authorization_transaction_id;
  const form = await send(browser, '/work-item/login?transaction=' + transaction);
  assert.equal(form.status, 200);
  assert.equal(form.referrer, 'strict-origin');
  const csrf = /name="csrf" value="([a-f0-9]+)"/.exec(form.text)?.[1];
  assert(csrf && form.cookie);
  const headers = { Cookie: form.cookie, Origin: loginOrigin };
  const answer = { transaction, email, password, csrf };
  assert.equal((await send(browser, '/work-item/login', answer, { ...headers, Origin: 'null' })).status, 403);
  assert.equal((await send(browser, '/work-item/login', { ...answer, csrf: entropy() }, headers)).status, 403);
  const response = await send(browser, '/work-item/login', answer, headers);
  assert.equal(response.status, 303);
  const callback = new URL(response.location!);
  assert.equal(callback.searchParams.get('state'), state);
  const requestCode = { authorizationTransactionId: transaction, code: callback.searchParams.get('code'), state, codeVerifier };
  const exchange = (data: object) => send(transport, '/work-item/login/exchange', data, { Authorization: secretHeader });
  assert.equal((await exchange({ ...requestCode, state: entropy() })).status, 401);
  const wrongProof = 'Basic ' + Buffer.from(paired.clientId + ':' + entropy()).toString('base64');
  assert.equal((await send(transport, '/work-item/login/exchange', requestCode, { Authorization: wrongProof })).status, 401);
  const consumed = await exchange(requestCode);
  assert.equal(consumed.status, 200);
  assert.deepEqual(Object.keys(JSON.parse(consumed.text)).sort(), ['expiresAt','loginRef']);
  loginRef = JSON.parse(consumed.text).loginRef;
  assert.equal((await exchange(requestCode)).status, 409);
  const registered = await prisma.humanClient.findUniqueOrThrow({ where: { clientId: paired.clientId } });
  assert.equal(await prisma.humanAudienceGrant.count({ where: { humanClientId: registered.id } }), 0);
  assert.equal(await prisma.refreshCredential.count({ where: { humanClientId: registered.id } }), 0);
  const pairedPost = (submit: boolean) => post(submit, {}, undefined, client, transport);
  assert.equal((await pairedPost(false)).status, 200);
  if (getV1RuntimeSnapshot().contractVersion === '1.12.0') {
    const initial = process.cwd();
    try {
      process.chdir(cwd);
      assert.equal((await pairedPost(false)).status, 503);
    } finally { process.chdir(initial); }
  }
  challenge = entropy();
  const confirmed = await pairedPost(true);
  assert.equal(confirmed.status, 200);
  assert.equal(verify(confirmed.body.work_item_confirmation).action_digest, body.action_digest);
  assert.equal(verify(confirmed.body.work_item_attestation).sub, actor.id);
  assert.equal((await pairedPost(true)).status, 409);
  const target = { audienceId: recipient.audienceId };
  await prisma.authAudience.update({ where: target, data: { version: 2 } });
  assert.equal((await pairedPost(false)).status, 403);
  assert.equal((await prisma.authAudience.findUniqueOrThrow({ where: target })).version, 2);
  const stop = { ...who, id: id(), action: 'stop', approval: entropy(), policy: paired };
  await prisma.authAudience.update({ where: target, data: { version: 1 } });
  // The registered deployment can select the owner channel instead of the
  // browser. Closing the original listener must precede the replacement.
  const startPath = '/work-item/login/begin';
  const ownerPath = '/work-item/login/owner';
  const startOwner = () => send(transport, startPath, { state, codeChallenge: pkceS256(codeVerifier) });
  const ownerLogin = (data: object, auth = secretHeader) =>
    send(transport, ownerPath, data, { Authorization: auth });
  const unbound = JSON.parse((await startOwner()).text).authorization_transaction_id;
  const unboundData = { authorizationTransactionId: unbound, state, codeVerifier };
  assert.equal((await ownerLogin(unboundData)).status, 400);
  const closed = once(remote, 'close');
  remote.close();
  await closed;
  const material = { entityId: 'item_a', revision: '1', sha256: hash(id()) };
  const boundOption = { ...option, ...material };
  const { activationId, instanceId, definitionVersionId, visitId, stateVersion, transitionId } = option;
  const materialLockId = id();
  const action_digest = hash(JSON.stringify(['hwi/1',domainId,actor.id,'1',instanceId,
    definitionVersionId,visitId,activationId,'1',transitionId,option.effect,...Object.values(material),null]));
  let consent = false;
  const pairedEvidence: WorkItemEvidence = {
    ...evidence,
    async withGrant(q, issue) {
      if (allowed) await issue({ ...q, allowed: true, grant_epoch: 1, expiresAt, option: boundOption });
    },
    async interaction() {
      assert(consent);
      return { ...await evidence.interaction(), action_digest };
    },
    async material() {
      return { activationId, domainId, ...material, materialLockId, action_digest,
        idempotencyKey: command, state: 'held_until_reconciled' as const };
    },
  };
  const challenges = new Set<string>();
  let change: Record<string, unknown> = { sessionBound: false };
  let scopeChecks = 0;
  const provider: NonNullable<Parameters<typeof createPairedWorkItemServer>[0]['owner']> = {
    subject: actor.id, item: { activationId, instanceId, definitionVersionId, visitId, stateVersion, ...material },
    installationSha256: hash(id()),
    async verify(q) {
      assert(!challenges.has(q.challenge));
      challenges.add(q.challenge);
      assert.equal(q.stateSha256, hash(state));
      assert.equal(q.sub, actor.id);
      assert.equal(q.instanceId, instanceId);
      assert.equal(q.activationId, activationId);
      assert.equal(q.clientId, paired.clientId);
      assert.equal(q.domainId, domainId);
      scopeChecks++;
      return { ...q, sessionBound: true, expiresAt: Math.floor(Date.now()/1000) + 55, ...change };
    },
  };
  const opts = { ...paired, tls, evidence: pairedEvidence };
  assert.throws(() => createPairedWorkItemServer({ ...opts, owner: undefined }));
  const ownerServer = createPairedWorkItemServer({ ...opts, owner: provider });
  t.after(() => { ownerServer.close(); });
  transport = await open(ownerServer);
  assert.notEqual((await ownerLogin(unboundData)).status, 200);
  assert.equal((await exchange(requestCode)).status, 400);
  assert.equal((await pairedPost(false)).status, 403);
  const ownerTx = JSON.parse((await startOwner()).text).authorization_transaction_id;
  const input = { authorizationTransactionId: ownerTx, state, codeVerifier };
  assert.notEqual((await send(browser, '/work-item/login?transaction=' + ownerTx)).status, 200);
  assert.equal((await ownerLogin({ ...input, sub: actor.id })).status, 400);
  assert.equal((await ownerLogin(input, wrongProof)).status, 401);
  assert.equal((await ownerLogin({ ...input, codeVerifier: entropy() })).status, 401);
  assert.equal((await ownerLogin({ ...input, state: entropy() })).status, 401);
  assert.equal(scopeChecks, 0);
  const sessions = () => prisma.humanSession.count({ where: { humanClientId: registered.id } });
  const before = await sessions();
  for (change of [{ sessionBound: false }, { challenge: entropy() }, { purpose: 'submit' },
    { loginRef: id() }, { sub: id() }, { clientId: id() }, { instanceId: id() },
    { domainId: id() }, { activationId: id() }, { stateSha256: entropy() },
    { expiresAt: 1 }, { expiresAt: expiresAt + 600 }, { untrusted: true }]) {
    assert.equal((await ownerLogin(input)).status, 401);
  }
  assert.equal(await sessions(), before);
  change = {};
  const logins = await Promise.all([ownerLogin(input),ownerLogin(input)]);
  assert.equal(logins.filter(x => x.status === 200).length, 1);
  const ownerReply = JSON.parse(logins.find(x => x.status === 200)!.text);
  assert.deepEqual(Object.keys(ownerReply).sort(), ['expiresAt','loginRef']);
  assert.equal(ownerReply.loginRef, ownerTx);
  assert(ownerReply.expiresAt <= Math.min(expiresAt, Math.floor(Date.now()/1000) + 300));
  assert.equal(await sessions(), before + 1);
  assert.equal(await prisma.authorizationCode.count({ where: { authorizationTransactionId: ownerTx } }), 0);
  assert.equal(await prisma.refreshCredential.count({ where: { humanClientId: registered.id } }), 0);
  assert.equal((await ownerLogin(input)).status, 409);
  loginRef = ownerTx;
  change = { sessionBound: false };
  assert.equal((await pairedPost(false)).status, 401);
  change = {};
  const total = () => prisma.authSecurityAudit.count({ where: { eventType: 'hwi.confirm' } });
  const priorCount = await total();
  assert.equal((await pairedPost(false)).status, 200);
  assert.equal(await total(), priorCount);
  command = id();
  challenge = entropy();
  const submitOwner = () => post(true, {}, JSON.stringify({ ...body, materialLockId, action_digest }), client, transport);
  assert.notEqual((await submitOwner()).status, 200);
  consent = true;
  boundOption.sha256 = hash(id());
  assert.equal((await submitOwner()).status, 403);
  boundOption.sha256 = material.sha256;
  change = { purpose: 'read' };
  assert.equal((await submitOwner()).status, 401);
  change = {};
  assert.equal(await total(), priorCount);
  const accepted = await submitOwner();
  assert.equal(accepted.status, 200);
  assert.equal(verify(accepted.body.work_item_confirmation).action_digest, action_digest);
  assert.equal((await submitOwner()).status, 409);
  assert.equal(await total(), priorCount + 1);
  assert.equal((await pairedPost(false)).status, 200);
  const replacement = () => ({ ...register, action: 'rotate', id: id(), approval: entropy(),
    policy: { ...paired, clientId: id(), clientCertSha256: entropy(), redirectUri: paired.redirectUri + '/' + id() },
    previousPolicy: paired, previousStop: stop.id, credentialVerifier: hashClientSecret(entropy()) });
  const next = replacement();
  await assert.rejects(apply(next), { status: 409 });
  assert.equal((await apply(stop)).replay, false);
  assert.equal((await apply(stop)).replay, true);
  assert.equal((await pairedPost(false)).status, 403);
  await assert.rejects(apply({ ...register, policy: next.policy, id: id() }), { status: 409 });
  await assert.rejects(apply({ ...next, previousStop: id() }), { status: 409 });
  await assert.rejects(apply({ ...next, previousPolicy: next.policy }), { status: 409 });
  await assert.rejects(apply({ ...next, credentialVerifier: register.credentialVerifier }), { status: 409 });
  for (const delta of [{ expiresAt: expiresAt + 1 }, { domainId: id() }, { submit: false },
    { clientId: paired.clientId }, { clientCertSha256: paired.clientCertSha256 }, { redirectUri: paired.redirectUri }]) {
    await assert.rejects(apply({ ...next, policy: { ...next.policy, ...delta } }), { status: 409 });
  }
  const contenders = [next, replacement()];
  const settled = await Promise.allSettled(contenders.map(apply));
  assert.equal(settled.filter(r => r.status === 'fulfilled').length, 1);
  const winner = contenders[settled.findIndex(r => r.status === 'fulfilled')];
  assert.equal((await apply(winner)).replay, true);
  await assert.rejects(apply(replacement()), { status: 409 });
  assert.equal((await apply(register)).replay, true);
  assert.equal((await pairedPost(false)).status, 403);
  assert.equal((await prisma.humanClient.findUniqueOrThrow({ where: { id: registered.id } })).status, 'revoked');
  const { checkClient, dedicatedPolicy } = await import('../../src/lib/oauth/v1/work-item-client.js');
  const current = await prisma.$transaction(tx => checkClient(tx, dedicatedPolicy(winner.policy)));
  assert.equal(current.clientId, winner.policy.clientId);
  assert.equal(current.audienceGrants.length, 0);
  const end = { ...stop, id: id(), policy: winner.policy };
  assert.equal((await apply(end)).replay, false);
  await assert.rejects(apply(replacement()), { status: 409 });
  await assert.rejects(prisma.$transaction(tx => checkClient(tx, dedicatedPolicy(winner.policy))));
  assert.equal((await apply(winner)).replay, true);
  assert.equal(await prisma.authSecurityAudit.count({ where: { eventType: 'hwi.client.registered' } }), 2);
});
