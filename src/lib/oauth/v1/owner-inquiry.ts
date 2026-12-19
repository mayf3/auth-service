import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { getV1AudienceDefinitions, initializeAuthContract } from './contract.js';
import { findV1AudienceMismatch } from './grant-migration.js';

export const resource = 'agent-core-owner-inquiry-v1';
export const scope = 'inquiry.read';
export const migration = 'owner-inquiry-v1';
export const eventPrefix = 'owner_inquiry_v1.';
const id = z.string().regex(/^[a-zA-Z0-9._-]{1,96}$/);
const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const target = z.object({
  principal_id: uuid, machine_client_id: uuid, client_id: z.string().regex(/^[A-Za-z0-9._-]{1,256}$/),
}).strict();
const phase = z.enum(['registry', 'supply', 'deliver', 'acknowledge', 'revoke']);
export const mandateSchema = z.object({
  migration_id: z.literal(migration), phase, operation_id: uuid, target,
  source_git_commit: z.string().regex(/^[0-9a-f]{40}$/), runtime_digest: sha,
  environment: id, database_digest: sha, operator_id: id, approval_ref: id, reason: id,
  verifier_id: id, verification_ref: id, previous_receipt_sha256: sha.nullable(),
  expires_at: z.number().int().safe().positive(), close_at: z.number().int().safe().positive(),
  revocation_ref: id, attempts: z.literal(1), core_disabled: z.literal(true),
  revocation_ready: z.literal(true), protected_handling: z.literal(true),
}).strict();
export type Mandate = z.infer<typeof mandateSchema>;
export type Target = z.infer<typeof target>;
export type Phase = Mandate['phase'];
export type Store = Prisma.TransactionClient;
export class InquiryRefusal extends Error {}
export function requireState(value: unknown, code = 'STATE_REFUSED'): asserts value {
  if (!value) throw new InquiryRefusal(code);
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([k, v]) => [k, sorted(v)]));
  }
  return value;
}
export const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(sorted(value))).digest('hex');

export function registryRow() {
  const row = getV1AudienceDefinitions().find((entry) => entry.audienceId === resource);
  requireState(row && row.registeredScopes.length === 1 && row.registeredScopes[0] === scope, 'RUNTIME_REFUSED');
  return { ...row, acceptedPrincipalTypes: [...row.acceptedPrincipalTypes],
    registeredScopes: [...row.registeredScopes], version: 1 };
}

function projected(phase: Phase | null, target: Target) {
  if (!phase) return null;
  const registry = registryRow();
  if (phase === 'registry') return { registry };
  const revoked = phase === 'revoke';
  return { registry, ...target, principal_type: 'service', agent_id: null,
    principal_status: revoked ? 'disabled' : 'active', client_status: revoked ? 'revoked' : 'active',
    allowed_resources: [], allowed_scopes: [],
    grant: revoked ? null : { audience_id: resource, scopes: [scope], version: 1 } };
}

export function transition(mandate: Mandate, prior: Phase | null) {
  const { phase, target } = mandate;
  requireState((!prior && phase === 'registry') || (prior === 'registry' && phase === 'supply')
    || (prior === 'supply' && phase === 'deliver') || (prior === 'deliver' && phase === 'acknowledge')
    || (phase === 'revoke' && (prior === 'supply' || prior === 'deliver' || prior === 'acknowledge')),
  'PHASE_REFUSED');
  return {
    mandate, before_value: projected(prior, target), after_value: projected(phase, target),
    expected_grant_version: !prior || prior === 'registry' ? null : 1,
  };
}
export type Receipt = ReturnType<typeof transition> & {
  plan_sha256: string; unaffected_sha256: string; custody_sha256: string | null; timestamp: number; disposition: 'committed';
};

export function checkMandate(m: Mandate, previous: Receipt | null, at: number) {
  requireState(m.operator_id !== m.verifier_id && at < m.expires_at
    && (m.phase === 'revoke' || m.expires_at <= m.close_at)
    && m.target.machine_client_id !== m.target.principal_id
    && m.previous_receipt_sha256 === (previous ? digest(previous) : null), 'MANDATE_REFUSED');
  if (previous) {
    const prior = previous.mandate;
    requireState(isDeepStrictEqual(prior.target, m.target) && m.environment === prior.environment
      && m.database_digest === prior.database_digest && m.close_at === prior.close_at
      && m.revocation_ref === prior.revocation_ref && m.approval_ref !== prior.approval_ref,
    'MANDATE_CHAIN_REFUSED');
  }
}

// Follow the immutable event chain. A row created by backfill, a second holder,
// an old receipt, or an independent client bearing similar labels cannot enroll.
export async function history(db: Store): Promise<Receipt[]> {
  const rows = await db.authSecurityAudit.findMany({ where: { eventType: { startsWith: eventPrefix } }, take: 6 });
  requireState(rows.length < 6, 'AUDIT_REFUSED');
  const receipts: Receipt[] = [];
  while (rows.length) {
    const prior = receipts.at(-1) ?? null;
    const idx = rows.findIndex((row) =>
      (row.details as unknown as Receipt)?.mandate?.previous_receipt_sha256 === (prior ? digest(prior) : null));
    requireState(idx !== -1, 'AUDIT_CHAIN_REFUSED');
    const [row] = rows.splice(idx, 1);
    const details = row.details as unknown as Receipt;
    const m = mandateSchema.parse(details.mandate);
    const timestamp = row.timestamp.getTime();
    checkMandate(m, prior, timestamp);
    const intent = transition(m, prior?.mandate.phase ?? null);
    const unaffected_sha256 = sha.parse(details.unaffected_sha256);
    const bound = m.phase !== 'registry' && m.phase !== 'revoke';
    const custody_sha256 = bound ? sha.parse(details.custody_sha256) : null;
    if (m.phase === 'deliver' || m.phase === 'acknowledge') {
      requireState(custody_sha256 === prior?.custody_sha256, 'CUSTODY_CHAIN_REFUSED');
    }
    const plan_sha256 = digest({ ...intent, unaffected_sha256, custody_sha256 });
    requireState(row.id === m.operation_id && row.requestCorrelationId === m.operation_id
      && row.eventType === eventPrefix + m.phase && row.result === 'success'
      && isDeepStrictEqual(details, { ...intent, unaffected_sha256, custody_sha256, plan_sha256, timestamp, disposition: 'committed' })
      && !receipts.some((r) => r.mandate.phase === m.phase || r.mandate.approval_ref === m.approval_ref),
    'AUDIT_REFUSED');
    receipts.push(details);
  }
  return receipts;
}

// Validate live projections independently of the historical receipt. Select
// only the dedicated verifier, never any unrelated credential material.
export async function verifyProjection(db: Store, t: Target, stage: Phase | null) {
  const audience = await db.authAudience.findUnique({ where: { audienceId: resource }, include: {
    _count: { select: { machineGrants: true, humanGrants: true, delegationGrants: true, acceptedByProxies: true } },
  } });
  const exists = !!stage && stage !== 'registry';
  const revoked = stage === 'revoke';
  const active = exists && !revoked;
  requireState(!stage ? !audience : audience && !findV1AudienceMismatch(registryRow(), audience)
    && isDeepStrictEqual(audience._count, { machineGrants: active ? 1 : 0,
      humanGrants: 0, delegationGrants: 0, acceptedByProxies: 0 }), 'REGISTRY_REFUSED');
  const principal = await db.machinePrincipal.findUnique({ where: { id: t.principal_id },
    include: { trustedProxy: { select: { id: true } }, _count: { select: { clients: true } } } });
  const clients = await db.machineClient.findMany({ where: { OR: [
    { clientId: { equals: t.client_id, mode: 'insensitive' } }, { id: t.machine_client_id },
    { machinePrincipalId: t.principal_id }, { allowedResources: { has: resource } },
  ] }, take: 2, select: { id: true, clientId: true } });
  requireState(!await db.humanClient.count({ where: { clientId: { equals: t.client_id, mode: 'insensitive' } } })
    && clients.length === Number(exists), 'CLIENT_COLLISION');
  if (!exists) {
    requireState(!principal, 'PRINCIPAL_COLLISION');
    return null;
  }
  requireState(principal && principal.principalType === 'service' && principal.agentId === null
    && principal.externalRef === null && principal.ownerUserId === null && principal.requestDigest === null
    && principal.status === (revoked ? 'disabled' : 'active') && !!principal.disabledAt === revoked
    && principal._count.clients === 1 && !principal.trustedProxy, 'PRINCIPAL_REFUSED');
  const client = await db.machineClient.findUnique({ where: { id: t.machine_client_id },
    include: { accessGrants: true, trustedProxy: { select: { id: true } } } });
  requireState(client && client.clientId === t.client_id && client.machinePrincipalId === t.principal_id
    && client.externalRef === null && client.rotatedAt === null && !client.trustedProxy
    && client.allowedResources.length === 0 && client.allowedScopes.length === 0
    && client.status === (revoked ? 'revoked' : 'active') && !!client.revokedAt === revoked
    && client.accessGrants.length === Number(active), 'CLIENT_REFUSED');
  if (active) {
    requireState(await db.machineClient.count({ where: { secretHash: client.secretHash } }) === 1,
      'SHARED_VERIFIER_REFUSED');
    const [grant] = client.accessGrants;
    requireState(grant.audienceId === resource && grant.version === 1 && isDeepStrictEqual(grant.scopes, [scope]),
      'GRANT_REFUSED');
  }
  return client;
}

export async function verifyInquiryHolder(db: Store, t: Target, verifier: string) {
  const receipt = (await history(db)).at(-1);
  requireState(receipt?.mandate.phase === 'acknowledge' && Date.now() < receipt.mandate.close_at
    && receipt.mandate.runtime_digest === initializeAuthContract('v1').runtimeDigest
    && isDeepStrictEqual(receipt.mandate.target, t), 'IDENTITY_REFUSED');
  const client = await verifyProjection(db, t, 'acknowledge');
  requireState(client && client.secretHash === verifier && Date.now() < receipt.mandate.close_at, 'IDENTITY_REFUSED');
}
