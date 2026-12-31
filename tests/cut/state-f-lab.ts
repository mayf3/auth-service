import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, X509Certificate, type KeyObject } from 'node:crypto';
import fs from 'node:fs';
import { request } from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { createServer } from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AuditEvent, Challenge, Installation, Proof, Source, StateFDatabase, StateFOptions } from '../../src/cut/state-f/index.js';

const root = process.env.CANDIDATE_ROOT;
if (root) assert(path.isAbsolute(root) && fs.realpathSync(root) === root);
const entry = root ? pathToFileURL(path.join(root, 'index.js')).href : '../../src/cut/state-f/index.js';
const { createStateFServer }: typeof import('../../src/cut/state-f/index.js') = await import(entry);
const local = '127.0.0.1';
const target = 'mc_-' + randomBytes(16).toString('base64url') + '_';
const agent = 'agt_' + randomBytes(6).toString('hex');
const clientId = 'mc_' + randomBytes(18).toString('base64url');
const actor = { clientId, principalId: randomUUID() };
const hash = () => randomBytes(32).toString('hex');
const signing = generateKeyPairSync('rsa', { modulusLength: 2048 });
const authority = generateKeyPairSync('ed25519');
const ledger = generateKeyPairSync('ed25519');
const kid = 'cut-' + randomUUID();
const scope = 'auth.identity.provision';
export const fixture = { target, agent, actor, scope };
const bytes = (v: unknown) => Buffer.from(JSON.stringify(v));
function confirm(key: KeyObject, v: unknown) { return sign(null, bytes(v), key).toString('base64url'); }

// All synthetic. No listener, credential or home inherited from a normal installation.
function certificates() {
  const dir = fs.realpathSync(fs.mkdtempSync('/tmp/auth-cut-'));
  try {
    fs.chmodSync(dir, 0o700);
    const file = (name: string) => path.join(dir, name);
    const read = (name: string) => fs.readFileSync(file(name), 'utf8');
    const run = (...args: string[]) => execFileSync('openssl', args, {
      cwd: dir, timeout: 10000, stdio: 'ignore',
      env: { PATH: process.env.PATH, HOME: dir, OPENSSL_CONF: '/dev/null' },
    });
    fs.writeFileSync(file('ca.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n[ca]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n');
    const options = ['-config', 'ca.cnf', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes'];
    run('req', '-x509', ...options, '-subj', '/CN=cut-lab', '-days', '1', '-extensions', 'ca',
      '-keyout', 'ca.key', '-out', 'ca.pem');
    for (const [i, name] of ['issuer', 'caller', 'other'].entries()) {
      fs.writeFileSync(file('leaf.cnf'), 'basicConstraints=critical,CA:FALSE\nsubjectAltName=IP:' + local
        + '\nextendedKeyUsage=' + (i ? 'clientAuth' : 'serverAuth') + '\n');
      run('req', '-new', ...options, '-subj', '/CN=' + name, '-keyout', name + '.key', '-out', 'leaf.csr');
      run('x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-set_serial',
        String(i + 1), '-days', '1', '-extfile', 'leaf.cnf', '-out', name + '.pem');
    }
    return {
      tls: { key: read('issuer.key'), certificate: read('issuer.pem'), peer: read('caller.pem'), clientRoot: read('ca.pem') },
      client: { cert: read('caller.pem'), key: read('caller.key') },
      other: { cert: read('other.pem'), key: read('other.key') },
    };
  } finally {
    fs.rmSync(dir, { recursive: true });
    assert.equal(fs.existsSync(dir), false);
  }
}
async function reserve() {
  const s = createServer();
  await new Promise<void>((resolve, reject) => {
    s.once('error', reject);
    s.listen({ host: local, port: 0 }, resolve);
  });
  const addr = s.address();
  assert(addr && typeof addr !== 'string' && addr.address === local);
  await new Promise<void>(resolve => s.close(() => resolve()));
  return addr.port;
}

export function token(overrides = {}, header = {}, duplicate = false) {
  const iat = Math.floor(Date.now() / 1000);
  const h = bytes({ alg: 'RS256', typ: 'JWT', kid, ...header }).toString('base64url');
  const claims = { iss: 'auth-service', aud: 'svc-auth', sub: actor.principalId, client_id: actor.clientId,
    iat, nbf: iat, exp: iat + 600, jti: randomUUID(), principal_type: 'service', token_use: 'access',
    type: 'access', version: 'v1', scope, ...overrides };
  const body = JSON.stringify(claims);
  const message = h + '.' + Buffer.from(duplicate ? '{"scope":"other",' + body.slice(1) : body).toString('base64url');
  return message + '.' + sign('RSA-SHA256', Buffer.from(message), signing.privateKey).toString('base64url');
}
export interface Request {
  target?: string; method?: string; token?: string; headers?: Record<string, string | string[]>;
  peer?: 'other' | 'none'; body?: string;
}
export async function laboratory(db: StateFDatabase, source: Source) {
  const { tls, client, other } = certificates();
  const port = await reserve();
  // The lab controller pins its own review before the first product object
  // exists. The caller certificate comes from the caller's copy. Do not learn
  // any expected field from a challenge, the installed server or a product hash.
  const batch = hash(), approval = hash(), programSha = hash().slice(0, 40);
  const epoch = 1, opens = Date.now() - 1000, expires = Date.now() + 60000;
  const fingerprint = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  const publicId = (k: KeyObject) => fingerprint(k.export({ type: 'spki', format: 'der' }));
  const callerCert = new X509Certificate(client.cert);
  const reviewed = fingerprint(bytes({
    purpose: 'STATE_F', batch, environment: 'isolated', approval, epoch, programSha,
    host: local + ':' + port, opens, expires,
    caller: [clientId, actor.principalId], database: [source.database, source.role],
    targets: [{ clientId: target, agentId: agent }], issuers: [[kid, publicId(signing.publicKey)]],
    authId: publicId(authority.publicKey), auditId: publicId(ledger.publicKey),
    root: fingerprint(new X509Certificate(tls.clientRoot).raw),
    endpoint: fingerprint(new X509Certificate(tls.certificate).raw),
    peer: fingerprint(callerCert.raw), peerKey: publicId(callerCert.publicKey),
  }));
  const plan: Installation = structuredClone({
    port, source, actor, targets: [{ clientId: target, agentId: agent }], batch,
    programSha, environment: 'isolated', approval, epoch, opens, expires,
  });
  const issued = new Set<string>();
  const refused: string[] = [];
  const history: AuditEvent[] = [];
  const phases: Challenge[] = [];
  const fault = {
    audit: false, stale: false, limited: false,
    revoke: '' as string, onRecord: () => {},
  };
  let first: Proof | undefined;
  const options: StateFOptions = {
    installation: plan, tls, db, keys: [{ kid, publicKey: signing.publicKey }],
    control: {
      authority: authority.publicKey, auditKey: ledger.publicKey,
      sample(c) {
        phases.push(c);
        if (c.kind !== 'AUTH_STATE_F' || c.installation !== reviewed || c.epoch !== epoch
          || !Number.isSafeInteger(c.at) || c.at < opens || c.at >= expires
          || Math.abs(c.at - Date.now()) > 5000 || issued.has(c.nonce)) {
          refused.push(c.phase);
          throw new Error('Unapproved installation or stale challenge');
        }
        issued.add(c.nonce);
        if (fault.stale && first) return first;
        const disposition = c.phase === fault.revoke ? 'REVOKED'
          : fault.limited && c.phase === 'acquire' ? 'LIMITED' : 'CURRENT';
        const proof: Proof = { disposition, signature: confirm(authority.privateKey, [c, disposition]) };
        first ??= proof;
        return proof;
      },
      append(event) {
        history.push(event);
        fault.onRecord();
        return fault.audit ? '' : confirm(ledger.privateKey, event);
      },
    },
  };
  const open = (config: StateFOptions = options) => createStateFServer(config);
  const server = open();
  const get = (input: Request = {}) => new Promise<{ status: number; body: Record<string, string> }>((resolve, reject) => {
    const value = input.token ?? token();
    const headers = { ...(value ? { Authorization: 'Bearer ' + value } : {}), ...input.headers };
    const req = request({
      host: local, port, servername: '', checkServerIdentity: (_, cert) => checkServerIdentity(local, cert), method: input.method ?? 'GET', headers,
      path: '/api/v1/clients/' + (input.target ?? target),
      ca: tls.clientRoot, ...(input.peer === 'none' ? {} : input.peer ? other : client),
      minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3', rejectUnauthorized: true, agent: false,
    }, res => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('error', () => reject(new Error('response aborted')));
      res.on('end', () => {
        try {
          assert.equal(res.headers['cache-control'], 'no-store');
          const body = input.method === 'HEAD' ? {} : JSON.parse(Buffer.concat(chunks).toString('utf8'));
          resolve({ status: res.statusCode!, body });
        } catch { reject(new Error('nonconforming HTTP outcome')); }
      });
    });
    req.setTimeout(8000, () => req.destroy());
    req.on('error', () => reject(new Error('transport refused')));
    req.end(input.body);
  });
  return { server, open, options, history, phases, get, fault, refused, issued, reviewed };
}
