/** CTR-WTIIN-001..004/006. Synthetic transport peers only. No business customer, credential, grant or issuer. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomUUID, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, connect as tcpConnect } from 'node:net';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { after, test } from 'node:test';
import { connect, type ConnectionOptions } from 'node:tls';
import { pathToFileURL } from 'node:url';
import type { ClosedWtiConfig, ClosedWtiAudit, ClosedWtiInventory, ClosedWtiObservation } from '../../src/cut/wti/index.js';

const candidate = process.env.CANDIDATE_ROOT;
if (candidate !== undefined) assert.ok(isAbsolute(candidate));
const { startClosedWti }: typeof import('../../src/cut/wti/index.js') = candidate === undefined
  ? await import('../../src/cut/wti/index.js') : await import(pathToFileURL(join(candidate, 'index.js')).href);

const host = '127.0.0.1';
const root = mkdtempSync(join(tmpdir(), 'closed-probe-'));
after(() => rmSync(root, { force: true, recursive: true }));
const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');

function fingerprint(root: string) {
  const { outputs } = JSON.parse(readFileSync('scripts/auth-v1-subset.lock.json', 'utf8'));
  const entries = Object.keys(outputs).sort().map(name => {
    const file = readFileSync(join(root, name));
    const digest = sha(file);
    assert.deepEqual(outputs[name], { size: file.length, sha256: digest });
    return [name, file.length, digest];
  });
  assert.equal(entries.length, 9);
  return sha(JSON.stringify(entries));
}
const artifactId = candidate === undefined ? sha('synthetic-unpackaged') : fingerprint(candidate);

const read = (file: string) => readFileSync(join(root, file));
function openssl(...args: string[]) {
  execFileSync('openssl', args, {
    cwd: root, env: { HOME: root, PATH: process.env.PATH }, stdio: 'ignore', timeout: 10000,
  });
}
function identity(id: string, usage?: 'clientAuth' | 'serverAuth') {
  const cert = id + '.pem';
  const key = id + '.key';
  const extensions = usage ? [
    'basicConstraints=critical,CA:FALSE', 'keyUsage=critical,digitalSignature',
    'extendedKeyUsage=' + usage, 'subjectAltName=' + (usage === 'serverAuth' ? 'IP:' + host : 'DNS:' + id),
  ] : ['basicConstraints=critical,CA:TRUE', 'keyUsage=critical,keyCertSign,cRLSign'];
  const cnf = id + '.cnf';
  writeFileSync(join(root, cnf), ['[req]', 'distinguished_name=dn', 'prompt=no',
    '[dn]', 'CN=' + id, '[cert]', ...extensions, ''].join('\n'), { mode: 0o600 });
  openssl('req', '-new', '-config', cnf, '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
    '-nodes', '-keyout', key, '-out', id + '.csr');
  openssl('x509', '-req', '-in', id + '.csr', '-extfile', cnf, '-extensions', 'cert',
    ...usage ? ['-CA', 'root.pem', '-CAkey', 'root.key', '-CAcreateserial'] : ['-signkey', key],
    '-days', '1', '-out', cert);
  return { cert: read(cert), key: read(key) };
}

const ca = identity('root').cert;
const server = identity('listener', 'serverAuth');
const broker = identity('broker', 'clientAuth');
const verifier = identity('verifier', 'clientAuth');
const other = identity('other', 'clientAuth');
const keys = ['new', 'previous'].map(kid => ({ kid, key: generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey }));
const publicSet = { keys: keys.map(({ kid, key }) => ({
  kty: 'RSA', use: 'sig', alg: 'RS256', kid, n: key.export({ format: 'jwk' }).n, e: key.export({ format: 'jwk' }).e,
})) };
const oauth = 'POST /oauth/token';
const jwks = 'GET /.well-known/jwks.json';
const unavailable = { message: 'WTI_CLOSED_UNAVAILABLE' };

async function newPort() {
  const r = createServer();
  r.listen(0, host);
  await once(r, 'listening');
  const address = r.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>(resolve => r.close(() => resolve()));
  assert.ok(address.port > 1023 && address.port !== 4001 && address.port !== 14431);
  return address.port;
}

async function install() {
  const port = await newPort();
  const audit: ClosedWtiAudit[] = [];
  const binding = { domain: 'local-' + randomUUID(), pid: process.pid, listenerId: randomUUID(),
    artifactSha256: artifactId, closedEpoch: randomUUID(), trustEpoch: randomUUID() };
  const runtimeSha256 = 'ac2bc8c45ef4ef01eaa319da139133ef2ce7e1f503c931c43243eb4a6db3bd9d';
  const peers: ClosedWtiConfig['peers'] = [
    { role: 'BROKER', identity: 'broker', installationSha256: sha('broker'), cert: broker.cert },
    { role: 'VERIFIER', identity: 'verifier', installationSha256: sha('verifier'), cert: verifier.cert },
  ];
  const pin = (cert: Buffer) => sha(new X509Certificate(cert).raw);
  const inventory: ClosedWtiInventory = {
    ...binding, resource: 'workflow-trace', issuer: 'auth-service', runtimeSha256,
    oauthTarget: 'https://' + host + ':' + port + '/oauth/token',
    jwksTarget: 'https://' + host + ':' + port + '/.well-known/jwks.json',
    rootSha256: pin(ca), serverSha256: pin(server.cert),
    peers: peers.map(({ cert, role, identity, installationSha256 }) => ({ identity, role, installationSha256, certificateSha256: pin(cert) })),
    activeKid: 'new', jwksSha256: sha(JSON.stringify(publicSet)),
  };
  const changes: Partial<ClosedWtiObservation> = {};
  let used = false;
  const config: ClosedWtiConfig = {
    ...binding, kind: 'ENGINEERING_SUBSET', port, ca, ...server, runtimeSha256, issuer: 'auth-service',
    peers, activeKid: 'new', publicKeys: keys,
    reserve(actual) {
      assert.equal(used, false);
      used = true;
      assert.deepEqual(actual, inventory);
      return true;
    },
    read() {
      const checkedAt = Date.now();
      return { ...binding, inventorySha256: sha(JSON.stringify(inventory)), revocation: 'ALL_GOOD',
        state: 'CLOSED', checkedAt, validUntil: checkedAt + 2000, ...changes };
    },
    audit(item) {
      audit.push(item);
      return true;
    },
  };
  return { config, changes, port, audit };
}

function wire(port: number, first: string, headers = '') {
  return first + ' HTTP/1.1\r\nHost: ' + host + ':' + port + '\r\nConnection: close\r\n' + headers + '\r\n';
}

function request(port: number, peer: ConnectionOptions, text: string) {
  return new Promise<string>(resolve => {
    const socket = connect({ host, port, ca, minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3',
      rejectUnauthorized: true, ...peer });
    let bytes = '';
    socket.setTimeout(3000, () => socket.destroy());
    socket.once('secureConnect', () => {
      assert.equal(socket.authorized, true);
      assert.equal(socket.getPeerX509Certificate()?.fingerprint256, new X509Certificate(server.cert).fingerprint256);
      assert.equal(socket.isSessionReused(), false);
      socket.write(text);
    });
    socket.on('data', chunk => { bytes += chunk.toString(); });
    socket.once('error', () => socket.destroy());
    socket.once('close', () => resolve(bytes));
  });
}

test('closed listener permits only a public V1 JWKS and an unconditional broker denial', async t => {
  const { config, port, audit } = await install();
  const handle = await startClosedWti(config);
  t.after(async () => { await handle.stop(); });
  assert.equal(handle.port, port);
  assert.deepEqual(Object.keys(handle).sort(), ['port', 'status', 'stop']);
  const denial = await request(port, broker, wire(port, oauth, 'Content-Length: 0\r\n'));
  assert.match(denial, /^HTTP\/1\.1 400 /);
  assert.match(denial, /cache-control: no-store/i);
  assert.deepEqual(JSON.parse(denial.split('\r\n\r\n')[1]), { error: 'invalid_target' });
  const bytes = await request(port, verifier, wire(port, jwks, 'Accept: application/json\r\nUser-Agent: probe\r\n'));
  assert.match(bytes, /^HTTP\/1\.1 200 /);
  assert.deepEqual(JSON.parse(bytes.split('\r\n\r\n')[1]), publicSet);
  const end = await handle.stop();
  assert.deepEqual(end, { kind: 'ENGINEERING_SUBSET', phase: 'STOPPED', connections: 2, requests: 2,
    rejected: 0, denials: 1, keyReads: 1, inFlight: 0, localFinishes: 2, uncertain: 0, sockets: 0 });
  assert.deepEqual(audit, ['LISTEN','INVALID_TARGET','PUBLIC_KEYS','STOP'].map((event, i) => ({ sequence: i + 1, event })));
  assert.deepEqual(await handle.stop(), end);
  await assert.rejects(startClosedWti(config), unavailable);
});

test('both peers must prove the current identity on a fresh TLS 1.3 connection', async t => {
  const { config, port } = await install();
  const handle = await startClosedWti(config);
  t.after(async () => { await handle.stop(); });
  const address = wire(port, jwks);
  for (const client of [
    {}, other, { ...verifier, ca: identity('unrelated').cert },
    { ...verifier, minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2' } as const,
  ]) assert.equal(await request(port, client, address), '');
  assert.equal(handle.status().requests, 0);
  assert.match(await request(port, broker, address), /^HTTP\/1\.1 403 /);
  assert.match(await request(port, verifier, wire(port, oauth)), /^HTTP\/1\.1 403 /);
  const status = await handle.stop();
  assert.equal(status.phase, 'STOPPED');
  assert.equal(status.keyReads + status.denials, 0);
  assert.equal(status.rejected, 2);
});

test('queries, proxy input, alternate methods, duplicate or framed probes never release keys', async t => {
  const { config, port } = await install();
  const handle = await startClosedWti(config);
  t.after(async () => { await handle.stop(); });
  const attempts = [
    wire(port, jwks + '?'), wire(port, jwks + '/'), wire(port, jwks.replace('GET', 'HEAD')),
    wire(port, jwks.replace('GET', 'POST')), wire(port, 'GET /oauth/token'), wire(port, 'GET /api/health'),
    wire(port, jwks).replace('Host: ' + host, 'Host: localhost'),
    ...['Host: ' + host + ':' + port, 'X-Forwarded-For: local', 'Forwarded: by=other',
      'Authorization:', 'Content-Type: text/plain', 'Accept: text/plain\r\nAccept: application/json',
      'Content-Length: 5', 'Content-Encoding: gzip', 'Transfer-Encoding: chunked',
      'Expect: 100-continue', 'Upgrade: extra'].map(h => wire(port, jwks, h + '\r\n')),
  ];
  for (const message of attempts) {
    const result = await request(port, verifier, message);
    assert.ok(!result.includes('"keys"') && !result.includes('200 OK') && !result.includes('100 Continue'));
  }
  assert.equal(handle.status().keyReads, 0);
  const end = await handle.stop();
  assert.equal(end.inFlight + end.sockets, 0);
});

test('missing controls, wrong installation, invalid key material and extra activation inputs fail before serving', async () => {
  const reference = await install();
  const { peers } = reference.config;
  const refused: Record<string, unknown>[] = [
    { kind: 'CUT_ARTIFACT' }, { enabled: true }, { runtimeSha256: sha('different') }, { issuer: 'other' },
    { pid: 0 }, { port: 0 }, { ca: other.cert }, { key: other.key }, { cert: broker.cert, key: broker.key },
    { peers: [] }, { peers: [peers[0], peers[0]] }, { peers: [{ ...peers[0], identity: 'other' }, peers[1]] },
    { peers: [peers[0], { ...peers[1], cert: server.cert }] }, { peers: [peers[1], peers[0]] },
    { activeKid: 'missing' }, { publicKeys: [] }, { publicKeys: [keys[0], { ...keys[1], kid: keys[0].kid }] },
    { publicKeys: [keys[0], { ...keys[0], kid: 'alias' }] }, { publicKeys: [{...keys[0], d: 'invalid'}] },
    { publicKeys: [{ kid: 'new', key: generateKeyPairSync('ed25519').publicKey }] },
    { publicKeys: [{ kid: 'new', key: generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey }] },
    { publicKeys: [{ kid: 'new', key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey }] },
    { reserve: () => false }, { read: () => undefined }, { audit: () => false },
    { read: () => { throw new Error('do not repeat supplier diagnostics'); } },
  ];
  for (const delta of refused) {
    const { config } = await install();
    await assert.rejects(startClosedWti({ ...config, ...delta }), unavailable);
  }
});

test('a new epoch or missing audit between admission and send invalidates the pending operation', async () => {
  for (const control of ['closedEpoch', 'trustEpoch', 'domain', 'listenerId', 'inventorySha256',
    'state', 'validUntil', 'checkedAt', 'revocation', 'read lost', 'audit lost']) {
    const { config, port, changes } = await install();
    const base = config.read;
    let lost = false;
    config.read = () => {
      if (lost) throw new Error('control unavailable');
      return base();
    };
    config.audit = item => {
      if (item.event === 'PUBLIC_KEYS') {
        if (control === 'audit lost') throw new Error('write unavailable');
        else if (control === 'read lost') lost = true;
        else if (control === 'validUntil') changes.validUntil = Date.now();
        else if (control === 'checkedAt') changes.checkedAt = Date.now() + 10000;
        else Object.assign(changes, { [control]: randomUUID() });
      }
      return true;
    };
    const handle = await startClosedWti(config);
    try {
      assert.equal(await request(port, verifier, wire(port, jwks)), '');
      const end = await handle.stop();
      assert.equal(end.phase, 'UNKNOWN');
      assert.equal(end.keyReads + end.sockets + end.inFlight + end.localFinishes, 0);
      assert.equal(end.requests, 1);
    } finally {
      await handle.stop();
    }
  }
});

test('stop interrupts an admitted request before handoff and drains a pending TLS handshake', async t => {
  const { config, port } = await install();
  config.audit = ({ event }) => {
    if (event === 'PUBLIC_KEYS') void handle.stop();
    return true;
  };
  const handle = await startClosedWti(config);
  t.after(async () => { await handle.stop(); });
  const handshake = tcpConnect(port, host);
  t.after(() => { handshake.destroy(); });
  await once(handshake, 'connect');
  const ended = new Promise<void>(resolve => {
    handshake.once('error', () => handshake.destroy());
    handshake.once('close', () => resolve());
  });
  assert.equal(await request(port, verifier, wire(port, jwks)), '');
  const stop = handle.stop();
  assert.equal(handle.stop(), stop);
  const end = await stop;
  await ended;
  assert.equal(end.phase, 'STOPPED');
  assert.equal(end.requests, 1);
  assert.equal(end.connections, 2);
  assert.equal(end.keyReads + end.inFlight + end.sockets + end.uncertain + end.localFinishes, 0);
  assert.deepEqual(handle.status(), end);
});

test('the broker gets the same closed error without a challenge, continue or form parsing', async t => {
  const { config, port } = await install();
  const handle = await startClosedWti(config);
  t.after(async () => { await handle.stop(); });
  const variants = ['', 'Content-Type: application/x-www-form-urlencoded\r\n',
    'Authorization:\r\nAuthorization:\r\n', 'Content-Length: 12\r\nExpect: 100-continue\r\n',
    'Forwarded: by=other\r\n', 'Content-Type: text/plain\r\n'];
  for (const headers of variants) {
    const result = await request(port, broker, wire(port, oauth, headers));
    assert.match(result, /^HTTP\/1\.1 400 /);
    assert.deepEqual(JSON.parse(result.split('\r\n\r\n')[1]), { error: 'invalid_target' });
    assert.doesNotMatch(result, /100 Continue|www-authenticate/i);
  }
  assert.equal(handle.status().denials, variants.length);
  assert.equal(handle.status().keyReads, 0);
});

test('one authenticated transport is good for at most one release', async t => {
  const { config, port } = await install();
  const handle = await startClosedWti(config);
  t.after(async () => { await handle.stop(); });
  const first = wire(port, jwks).replace('Connection: close', 'Connection: keep-alive');
  const reply = await request(port, verifier, first + first);
  assert.ok((reply.match(/"keys"/g) ?? []).length <= 1);
  assert.equal(handle.status().keyReads, 1);
  const end = await handle.stop();
  assert.equal(end.sockets + end.inFlight, 0);
});

test('a lost control or audit during shutdown cannot certify a successful drain', async () => {
  for (const failure of ['audit', 'control']) {
    const { config, changes } = await install();
    config.audit = ({ event }) => {
      if (failure === 'audit' && event === 'STOP') throw new Error('lost');
      return true;
    };
    const handle = await startClosedWti(config);
    if (failure === 'control') changes.closedEpoch = randomUUID();
    const end = await handle.stop();
    assert.equal(end.phase, 'UNKNOWN');
    assert.equal(end.sockets, 0);
  }
});
