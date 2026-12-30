import { createHash } from 'node:crypto';
import { z } from 'zod';

// CTR-HWI-AUTH-001/003. Only the installation supplies these independent readers.
// No request carries an evidence URL, a subject, or assertions of eligibility.
export class WorkItemError extends Error {
  constructor(readonly status: 400 | 401 | 403 | 409 | 503) {
    super('work item request not accepted');
  }
}
export function requireFact(ok: unknown, status: WorkItemError['status'] = 403): asserts ok {
  if (!ok) throw new WorkItemError(status);
}
export const hash = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
const uuid = z.string().regex(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
const nonzero = uuid.refine(s => !/^0{8}-(?:0{4}-){3}0{12}$/.test(s));
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const positive = z.number().int().positive().safe();
const version = positive.max(2147483647);
const key = z.string().regex(/^[!-~]{1,128}$/);
export const pairing = z.object({
  clientId: z.string().regex(/^[!-~]{1,96}$/).refine(s => !s.includes('*')),
  loginAudience: z.string().min(1), domainId: nonzero, submit: z.boolean(),
  clientCertSha256: digest, expiresAt: positive,
}).strict();
export type Pair = z.infer<typeof pairing>;
const base = z.object({ domainId: nonzero }).strict();
const choice = z.object({
  activationId: uuid, transitionId: uuid, expectedStateVersion: version, action_digest: digest,
  interactionRef: key,
});
const submission = base.merge(choice).extend({ materialLockId: nonzero.nullable() }).strict();
export const readRequest = z.object({ loginRef: uuid, body: base }).strict();
export const submitRequest = readRequest.extend({ body: submission, idempotencyKey: key });
export type Input = z.infer<typeof readRequest> | z.infer<typeof submitRequest>;

export type Query = Readonly<{
  challenge: string; sub: string; clientId: string; domainId: string; loginRef: string;
  purpose: 'read' | 'submit'; activationId?: string; transitionId?: string;
}>;
const login = z.object({
  loginRef: uuid, stateSha256: digest, sessionBound: z.literal(true), expiresAt: positive,
}).strict();
const option = z.object({
  activationId: uuid, transitionId: uuid, instanceId: uuid, definitionVersionId: uuid,
  visitId: uuid, stateVersion: version, effect: z.enum(['ADVANCE', 'RETURN', 'TERMINATE']),
  entityId: z.string().regex(/^[a-zA-Z0-9_.-]{1,512}$/).refine(s => s !== '.' && s !== '..').nullable(),
  revision: z.string().max(512).regex(/^(0|[1-9][0-9]*)$/).nullable(),
  sha256: digest.nullable(), submissionDigest: digest.nullable(), questionSha256: digest,
}).strict();
const click = choice.extend({
  loginRef: uuid, challenge: z.string().regex(/^[a-f0-9]{32,128}$/), questionSha256: digest,
  idempotencyKey: key, explicit: z.literal(true), sameOrigin: z.literal(true),
  csrfVerified: z.literal(true), expiresAt: positive,
}).strict();
const lock = option.pick({ activationId: true, entityId: true, revision: true, sha256: true }).extend({
  domainId: uuid, materialLockId: nonzero, action_digest: digest, idempotencyKey: key,
  state: z.literal('held_until_reconciled'),
}).strict();
export type Grant = Query & {
  allowed: true; grant_epoch: number; expiresAt: number; option?: z.infer<typeof option>;
};
export interface WorkItemEvidence {
  // Serialize with revocation until the callback (including audit commit) completes.
  // Deny by not calling issue. Do not cache, retry or call in the background.
  withGrant(query: Query, issue: (grant: Grant) => Promise<void>): Promise<void>;
  login(query: Query): Promise<z.infer<typeof login>>;
  interaction(query: Query, ref: string): Promise<z.infer<typeof click>>;
  material(query: Query, ref: string): Promise<z.infer<typeof lock>>;
}

export async function verifyEvidence(readers: WorkItemEvidence, input: Input, q: Query,
  grant: Grant, stateSha256: string) {
  requireFact(grant.allowed === true && Object.entries(q).every(([k, v]) => grant[k as keyof Query] === v));
  const epoch = positive.parse(grant.grant_epoch);
  const expiry = positive.parse(grant.expiresAt);
  const session = login.parse(await readers.login(q));
  requireFact(session.loginRef === q.loginRef && session.stateSha256 === stateSha256);
  const until = Math.min(expiry, session.expiresAt);
  if (!('idempotencyKey' in input)) {
    requireFact(q.purpose === 'read');
    return { epoch, until };
  }

  const a = input.body;
  const current = option.parse(grant.option);
  const proof = click.parse(await readers.interaction(q, a.interactionRef));
  requireFact(q.purpose === 'submit' && proof.loginRef === q.loginRef
    && proof.interactionRef === a.interactionRef && proof.questionSha256 === current.questionSha256
    && proof.idempotencyKey === input.idempotencyKey && proof.action_digest === a.action_digest
    && [proof, current].every(x => x.activationId === a.activationId && x.transitionId === a.transitionId)
    && proof.expectedStateVersion === a.expectedStateVersion && current.stateVersion === a.expectedStateVersion, 409);

  // All JCS array elements are now validated ASCII strings or null.
  const { entityId, revision, sha256, submissionDigest } = current;
  const action = hash(JSON.stringify(['hwi/1', q.domainId, q.sub, String(epoch), current.instanceId,
    current.definitionVersionId, current.visitId, a.activationId, String(current.stateVersion),
    a.transitionId, current.effect, entityId, revision, sha256, submissionDigest]));
  requireFact(action === a.action_digest, 409);
  if (a.materialLockId === null) {
    requireFact(entityId === null && revision === null && sha256 === null, 409);
  } else {
    requireFact(entityId !== null && revision !== null && sha256 !== null, 409);
    const held = lock.parse(await readers.material(q, a.materialLockId));
    requireFact(held.materialLockId === a.materialLockId && held.domainId === q.domainId
      && held.activationId === a.activationId && held.entityId === entityId && held.revision === revision
      && held.sha256 === sha256 && held.action_digest === action && held.idempotencyKey === input.idempotencyKey, 409);
  }
  return {
    epoch, until: Math.min(until, proof.expiresAt), challengeHash: hash(proof.challenge),
    confirmation: {
      activation_id: a.activationId, workflow_instance_id: current.instanceId,
      definition_version_id: current.definitionVersionId, node_visit_id: current.visitId,
      transition_id: a.transitionId, expected_state_version: a.expectedStateVersion,
      idempotency_key: input.idempotencyKey, action_digest: action,
      material_lock_id: a.materialLockId, entity_id: entityId, revision, sha256, submission_digest: submissionDigest,
    },
  };
}
