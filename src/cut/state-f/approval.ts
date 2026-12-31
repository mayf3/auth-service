import { createHash, KeyObject, randomUUID, verify, X509Certificate } from 'node:crypto';
import { client, principal, Refusal, requireFact, type Identity } from './protocol.js';
import type { Source, Target } from './snapshot.js';

// A separate authority must match the *entire* plan to an independently approved
// deployment and the observed live process. It must never sign arbitrary plans.
// Every proof binds a new challenge. A held read is released only after delivery
// (or confirmed discard), never because a timeout expired.
export interface Installation {
  batch: string;
  environment: string;
  approval: string;
  epoch: number;
  programSha: string;
  actor: Identity;
  source: Source;
  targets: readonly Target[];
  opens: number;
  expires: number;
  port: number;
}
export type Phase = 'prepare' | 'acquire' | 'check' | 'commit' | 'retire';
export interface Challenge {
  kind: 'AUTH_STATE_F';
  nonce: string;
  installation: string;
  epoch: number;
  request: string;
  phase: Phase;
  at: number;
}
export interface Proof { disposition: 'CURRENT' | 'REVOKED' | 'LIMITED'; signature: string }
export interface AuditEvent {
  kind: 'AUTH_STATE_F_AUDIT';
  batch: string;
  epoch: number;
  request: string;
  start: number;
  at: number;
  result: string;
  delivery: 'UNKNOWN' | 'DISCARDED' | 'FLUSHED';
}
export interface Control {
  // Synchronous, bounded, independent linearization with the shutdown controller.
  // Sign UTF-8 JSON.stringify([challenge, disposition]) using the pinned field order.
  authority: KeyObject;
  sample(challenge: Readonly<Challenge>): Proof;
  // Append in the independent protected ledger before signing JSON.stringify(event).
  auditKey: KeyObject;
  append(event: Readonly<AuditEvent>): string;
}

function digest(data: Buffer | string) {
  return createHash('sha256').update(data).digest('hex');
}
function publicId(key: KeyObject, type: 'ed25519' | 'rsa') {
  requireFact(key instanceof KeyObject && key.type === 'public' && key.asymmetricKeyType === type);
  if (type === 'rsa') requireFact((key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048);
  return digest(key.export({ type: 'spki', format: 'der' }));
}
function confirmed(key: KeyObject, value: unknown, signature: string) {
  requireFact(typeof signature === 'string' && /^[A-Za-z0-9_-]{86}$/.test(signature));
  const sig = Buffer.from(signature, 'base64url');
  requireFact(sig.toString('base64url') === signature
    && verify(null, Buffer.from(JSON.stringify(value)), key, sig));
}
function isAgentId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(id);
}
const label = /^[a-zA-Z0-9._-]{1,128}$/;
const hash = /^[a-f0-9]{64}$/;
export interface Transport {
  certificate: string; key: string; peer: string; clientRoot: string;
}
export interface IssuingKey { kid: string; publicKey: KeyObject }

export function install(input: Installation, tls: Transport, keys: readonly IssuingKey[], control: Control) {
  const { batch, environment, approval, epoch, programSha, actor, source, targets, opens, expires, port }
    = structuredClone(input);
  requireFact(typeof batch === 'string' && hash.test(batch) && typeof approval === 'string'
    && hash.test(approval) && typeof environment === 'string' && label.test(environment)
    && Number.isSafeInteger(epoch) && epoch > 0 && typeof programSha === 'string'
    && /^[a-f0-9]{40}$/.test(programSha) && Number.isSafeInteger(opens) && Number.isSafeInteger(expires)
    && opens < expires && Number.isInteger(port) && port > 0 && port <= 65535);
  requireFact(typeof source.database === 'string' && label.test(source.database)
    && typeof source.role === 'string' && label.test(source.role));
  requireFact(typeof actor.clientId === 'string' && client.test(actor.clientId)
    && typeof actor.principalId === 'string' && principal.test(actor.principalId));
  const bindings = new Map<string, Target>();
  requireFact(Array.isArray(targets) && targets.length > 0);
  for (const target of targets) {
    requireFact(isAgentId(target.agentId)
      && typeof target.clientId === 'string' && client.test(target.clientId)
      && target.clientId !== actor.clientId && !bindings.has(target.clientId));
    bindings.set(target.clientId, { clientId: target.clientId, agentId: target.agentId });
  }
  const issuer = new Map<string, KeyObject>();
  const issuers = keys.map(({ kid, publicKey }) => {
    requireFact(typeof kid === 'string' && label.test(kid) && !issuer.has(kid));
    issuer.set(kid, publicKey);
    return [kid, publicId(publicKey, 'rsa')];
  });
  requireFact(issuer.size);
  const { authority, sample, append, auditKey } = control;
  const authId = publicId(authority, 'ed25519');
  const auditId = publicId(auditKey, 'ed25519');
  requireFact(authId !== auditId && typeof append === 'function' && typeof sample === 'function');
  const server = new X509Certificate(tls.certificate);
  const peer = new X509Certificate(tls.peer);
  const ca = new X509Certificate(tls.clientRoot);
  const address = '127.0.0.1';
  requireFact(ca.ca && !peer.ca && !server.ca && peer.verify(ca.publicKey)
    && peer.checkIssued(ca) && server.checkIP(address) === address
    && !server.publicKey.equals(peer.publicKey)
    && server.keyUsage?.includes('1.3.6.1.5.5.7.3.1') && peer.keyUsage?.includes('1.3.6.1.5.5.7.3.2'));
  const host = address + ':' + port;
  const installation = digest(JSON.stringify({
    purpose: 'STATE_F', batch, environment, approval, epoch, programSha, host, opens, expires,
    caller: [actor.clientId, actor.principalId], database: [source.database, source.role],
    targets: [...bindings.values()], issuers, authId, auditId,
    root: digest(ca.raw), endpoint: digest(server.raw), peer: digest(peer.raw),
    peerKey: digest(peer.publicKey.export({ type: 'spki', format: 'der' })),
  }));
  let last = Date.now();
  let unavailable = false;
  function clock() {
    const now = Date.now();
    requireFact(Number.isSafeInteger(now) && now >= last);
    last = now;
    requireFact(now >= opens && now < expires, 403);
    for (const cert of [server, ca, peer]) {
      requireFact(Date.parse(cert.validFrom) <= now && now < Date.parse(cert.validTo));
    }
    return now;
  }
  function attest(phase: Phase, request: string) {
    if (unavailable && phase !== 'retire') throw new Refusal(503);
    try {
      const challenge = Object.freeze({ kind: 'AUTH_STATE_F' as const, nonce: randomUUID(),
        installation, epoch, request, phase, at: clock() });
      const { disposition, signature } = sample(challenge);
      confirmed(authority, [challenge, disposition], signature);
      requireFact(clock() - challenge.at < 5000);
      if (disposition === 'LIMITED' && phase === 'acquire') throw new Refusal(429);
      requireFact(disposition !== 'REVOKED', 403);
      requireFact(disposition === 'CURRENT');
    } catch (error) {
      if (!(error instanceof Refusal && error.status === 429)) unavailable = true;
      throw error;
    }
  }
  function record(request: string, start: number, result: string, delivery: AuditEvent['delivery']) {
    try {
      const event = Object.freeze({ kind: 'AUTH_STATE_F_AUDIT' as const, batch, epoch, request, start,
        at: Date.now(), result, delivery });
      confirmed(auditKey, event, append(event));
    } catch {
      unavailable = true;
      throw new Refusal(503);
    }
  }
  return { actor, source, bindings, issuer, address, host, port, peer, server, ca, attest, record, clock };
}
