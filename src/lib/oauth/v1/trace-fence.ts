// CTR-AWTA-006. No JWT signing keys or control-plane private material belong here.
import { createHash, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';

export function requireTrace(condition: unknown, message = 'Trace control refused'): asserts condition {
  if (!condition) throw new Error(message);
}

// The WTI/1 subset excludes floats, unsafe integers, unpaired surrogates and non-JSON objects.
// Serialize keys explicitly: JSON.stringify reorders array-index-like object keys.
export function canonical(value: unknown): string {
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    requireTrace(Number.isSafeInteger(value));
    return JSON.stringify(value);
  }
  if (typeof value === 'string') {
    requireTrace(!/[\ud800-\udfff]/u.test(value));
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  requireTrace(typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype);
  return '{' + Object.keys(value).sort().map(key =>
    canonical(key) + ':' + canonical((value as Record<string, unknown>)[key])).join(',') + '}';
}
export function digest(value: unknown): string {
  return createHash('sha256').update(canonical(value)).digest('hex');
}
export const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
export const label = z.string().regex(/^[A-Za-z0-9_.:/-]{1,180}$/);
export const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const stamp = z.string().regex(/^[1-9][0-9]{0,15}$/).refine(v => Number.isSafeInteger(Number(v)));
export const action = z.enum(['REGISTER', 'CREATE', 'REPLACE', 'REVOKE']);
export const trace = 'workflow-trace';
const record = z.object({
  kind: z.literal('FENCE'), signerKeyId: label, signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
  body: z.object({
    wireProfile: z.literal('WTI/1'), changeId: uuid, tenantId: label, environmentId: label,
    audience: z.literal(trace), clientId: label.nullable(), operation: action,
    planDigest: hash, beforeDigest: hash, afterDigest: hash, closedEpoch: uuid,
    closureDigest: hash, issuedAt: stamp, expiresAt: stamp,
  }).strict(),
}).strict();
export type SignedFence = z.infer<typeof record>;
export type FencePlan = Pick<SignedFence['body'], 'tenantId' | 'environmentId' | 'operation' | 'clientId' | 'changeId'>
  & { before: unknown; after: unknown; opensAt: string; closesAt: string };

export function challenge(plan: FencePlan) {
  return {
    wireProfile: 'WTI/1' as const, changeId: plan.changeId, tenantId: plan.tenantId,
    environmentId: plan.environmentId, audience: trace, clientId: plan.clientId,
    operation: plan.operation, planDigest: digest(plan), beforeDigest: digest(plan.before),
    afterDigest: digest(plan.after),
  };
}
export interface FenceTrust {
  signerKeyId: string;
  publicKey: KeyObject;
  // The owner must keep all issuers and delivery processes fenced through commit
  // and independent readback. No lease timeout or network disconnect reopens them.
  currentClosure(epoch: string): { record: unknown; closedAt: string };
}

export function verifyFence(plan: FencePlan, bytes: string, trust: FenceTrust, now: number) {
  const signed = record.parse(JSON.parse(bytes));
  requireTrace(canonical(signed) === bytes);
  const { kind, signerKeyId, signature, body } = signed;
  const raw = Buffer.from(signature, 'base64url');
  requireTrace(signerKeyId === trust.signerKeyId && trust.publicKey.asymmetricKeyType === 'ed25519'
    && trust.publicKey.type === 'public' && raw.toString('base64url') === signature
    && verify(null, Buffer.from(canonical({ kind, signerKeyId, body })), trust.publicKey, raw));
  const { closedEpoch, closureDigest, issuedAt, expiresAt, ...bound } = body;
  requireTrace(canonical(bound) === canonical(challenge(plan)));
  const closure = trust.currentClosure(closedEpoch);
  requireTrace(digest(closure.record) === closureDigest
    && Number(stamp.parse(closure.closedAt)) <= Number(issuedAt)
    && Number(plan.opensAt) <= Number(issuedAt) && Number(issuedAt) <= now
    && now < Number(expiresAt) && Number(expiresAt) <= Number(plan.closesAt));
  return body;
}

export function oldTicketsDrained(lastIatUpperBound: number, verifierLowerBounds: number[]): boolean {
  return Number.isSafeInteger(lastIatUpperBound) && lastIatUpperBound > 0
    && verifierLowerBounds.length > 0 && verifierLowerBounds.every(bound =>
      Number.isSafeInteger(bound) && bound > lastIatUpperBound + 600 + 60);
}
