/** CTR-WTIIN-001..004. Only public V1 keys enter this closed listener. */
import { createHash, createPrivateKey, KeyObject, X509Certificate } from 'node:crypto';

const runtime = 'ac2bc8c45ef4ef01eaa319da139133ef2ce7e1f503c931c43243eb4a6db3bd9d';
export const loopback = '127.0.0.1';
export const oauth = '/oauth/token';
export const jwks = '/.well-known/jwks.json';
const sha = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const thumb = (key: KeyObject) => sha(key.export({ format: 'der', type: 'spki' }));

export function requireBound(condition: unknown): asserts condition {
  if (!condition) throw new Error('WTI_CLOSED_UNAVAILABLE');
}

function exact(object: object, names: string) {
  requireBound(Object.getPrototypeOf(object) === Object.prototype);
  const fields = names.split(' ');
  requireBound(Reflect.ownKeys(object).length === fields.length &&
    fields.every(k => Object.hasOwn(Object.getOwnPropertyDescriptor(object, k) ?? {}, 'value')));
}

type Role = 'BROKER' | 'VERIFIER';
type Peer = { role: Role; identity: string; installationSha256: string; cert: Buffer };
type Binding = {
  domain: string;
  pid: number;
  listenerId: string;
  artifactSha256: string;
  closedEpoch: string;
  trustEpoch: string;
};

export type ClosedWtiInventory = Readonly<Binding & {
  resource: 'workflow-trace';
  issuer: 'auth-service';
  runtimeSha256: string;
  oauthTarget: string;
  jwksTarget: string;
  rootSha256: string;
  serverSha256: string;
  peers: readonly Readonly<Omit<Peer, 'cert'> & { certificateSha256: string }>[];
  activeKid: string;
  jwksSha256: string;
}>;

export type ClosedWtiObservation = Binding & {
  state: 'CLOSED';
  checkedAt: number;
  validUntil: number;
  inventorySha256: string;
  revocation: 'ALL_GOOD';
};

export type ClosedWtiAudit = Readonly<{
  sequence: number;
  event: 'LISTEN' | 'REJECT' | 'INVALID_TARGET' | 'PUBLIC_KEYS' | 'STOP' | 'UNKNOWN';
}>;

/**
 * The installer owns the independent inventory, trusted clock, revocation checks and
 * durable one-use reservations. No request can supply or replace those references.
 * reserve must consume this generation and compare the complete installation.
 * read checks this same installation, including every pin and revocation.
 * inventorySha256 covers the UTF-8 JSON.stringify bytes passed to reserve.
 * audit acknowledges a synchronous, durable write. It records release intent only.
 */
export type ClosedWtiConfig = Binding & {
  kind: 'ENGINEERING_SUBSET';
  port: number;
  runtimeSha256: string;
  issuer: 'auth-service';
  ca: Buffer;
  cert: Buffer;
  key: Buffer;
  peers: readonly Peer[];
  activeKid: string;
  publicKeys: readonly { kid: string; key: KeyObject }[];
  reserve(inventory: ClosedWtiInventory): true;
  read(): ClosedWtiObservation;
  audit(item: ClosedWtiAudit): true;
};

function certificate(bytes: Buffer) {
  requireBound(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 16384);
  const cert = new X509Certificate(bytes);
  requireBound(bytes.equals(cert.raw) || bytes.toString('utf8').trim() === cert.toString().trim());
  return cert;
}

function leaf(cert: X509Certificate, root: X509Certificate, identity: string, usage: '1' | '2') {
  requireBound(!cert.ca && cert.checkIssued(root) && cert.verify(root.publicKey));
  requireBound(cert.keyUsage?.length === 1 && cert.keyUsage[0] === '1.3.6.1.5.5.7.3.' + usage);
  requireBound(cert.subjectAltName === identity);
}

function unique(values: string[]) {
  requireBound(new Set(values).size === values.length);
}

function rsaKeys({ activeKid, publicKeys }: ClosedWtiConfig) {
  requireBound(Array.isArray(publicKeys) && publicKeys.length > 0 && publicKeys.length <= 32);
  const keys = publicKeys.map(entry => {
    exact(entry, 'kid key');
    const { kid, key } = entry;
    requireBound(typeof kid === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(kid));
    requireBound(key instanceof KeyObject && key.type === 'public' && key.asymmetricKeyType === 'rsa' &&
      (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048);
    const { n, e } = key.export({ format: 'jwk' });
    requireBound(n && e);
    return { kty: 'RSA', use: 'sig', alg: 'RS256', kid, n, e };
  });
  requireBound(keys[0].kid === activeKid);
  unique(keys.map(k => k.kid));
  return JSON.stringify({ keys });
}

// Process-local replay guard. The supervisor must also prevent reuse after a restart.
const reserved = new Set<string>();
const name = (s: string) => typeof s === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(s);
const digest = (s: string) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);

export function prepare(config: ClosedWtiConfig) {
  exact(config, 'kind domain pid listenerId artifactSha256 closedEpoch trustEpoch port runtimeSha256 issuer ' +
    'ca cert key peers activeKid publicKeys reserve read audit');
  const { kind, domain, pid, listenerId, artifactSha256, closedEpoch, trustEpoch, port, peers, read, reserve, audit } = config;
  requireBound(kind === 'ENGINEERING_SUBSET' && pid === process.pid && config.runtimeSha256 === runtime &&
    config.issuer === 'auth-service' && digest(artifactSha256) && name(domain));
  requireBound(Number.isInteger(port) && port > 1023 && port <= 65535);
  requireBound([listenerId, closedEpoch, trustEpoch].every(name));
  unique([listenerId, closedEpoch, trustEpoch]);
  requireBound(!reserved.has(listenerId) && !reserved.has(closedEpoch));
  requireBound([read, reserve, audit].every(f => typeof f === 'function'));

  const root = certificate(config.ca);
  const server = certificate(config.cert);
  requireBound(root.ca && root.checkIssued(root) && root.verify(root.publicKey));
  leaf(server, root, 'IP Address:' + loopback, '1');
  requireBound(Buffer.isBuffer(config.key) && config.key.length <= 16384 &&
    server.checkPrivateKey(createPrivateKey(config.key)));
  requireBound(Array.isArray(peers) && peers.length >= 2 && peers.length <= 32);
  const certificates = [root, server];
  const roles = new Map<string, Role>();
  const pins = peers.map(peer => {
    exact(peer, 'role identity installationSha256 cert');
    const { role, identity, installationSha256 } = peer;
    requireBound((role === 'BROKER' || role === 'VERIFIER') && digest(installationSha256) && name(identity));
    const cert = certificate(peer.cert);
    leaf(cert, root, 'DNS:' + identity, '2');
    certificates.push(cert);
    roles.set(cert.fingerprint256, role);
    return Object.freeze({ identity, role, installationSha256, certificateSha256: sha(cert.raw) });
  });
  unique(pins.map(p => p.identity.toLowerCase()));
  requireBound(roles.size === peers.length && pins.some(p => p.role === 'BROKER') && pins.some(p => p.role === 'VERIFIER'));
  const body = rsaKeys(config);
  unique([...certificates.map(c => thumb(c.publicKey)), ...config.publicKeys.map(p => thumb(p.key))]);
  const host = loopback + ':' + port;
  const binding = { domain, pid, listenerId, artifactSha256, closedEpoch, trustEpoch };
  const inventory: ClosedWtiInventory = Object.freeze({
    ...binding, resource: 'workflow-trace', issuer: 'auth-service', runtimeSha256: runtime,
    oauthTarget: 'https://' + host + oauth, jwksTarget: 'https://' + host + jwks,
    rootSha256: sha(root.raw), serverSha256: sha(server.raw), peers: Object.freeze(pins),
    activeKid: config.activeKid, jwksSha256: sha(body),
  });
  const inventorySha256 = sha(JSON.stringify(inventory));
  let last = 0;
  let latestCheck = 0;
  function current() {
    const observation = read();
    exact(observation, 'domain pid listenerId artifactSha256 closedEpoch trustEpoch state checkedAt validUntil inventorySha256 revocation');
    const now = Date.now();
    const { checkedAt, validUntil } = observation;
    requireBound(now >= last && Number.isSafeInteger(checkedAt) && Number.isSafeInteger(validUntil) &&
      checkedAt >= latestCheck && checkedAt <= now && now < validUntil && validUntil - checkedAt <= 5000);
    requireBound(observation.inventorySha256 === inventorySha256 && observation.state === 'CLOSED' &&
      observation.revocation === 'ALL_GOOD' && Object.entries(binding).every(([k, v]) => observation[k as keyof Binding] === v));
    for (const c of certificates) requireBound(Date.parse(c.validFrom) <= now && now < Date.parse(c.validTo));
    last = now;
    latestCheck = checkedAt;
  }

  const tls = { ca: root.toString(), cert: server.toString(), key: Buffer.from(config.key) };
  reserved.add(listenerId);
  reserved.add(closedEpoch);
  requireBound(reserve(inventory) === true);
  current();
  return { tls, host, port, roles, body, current, audit };
}
