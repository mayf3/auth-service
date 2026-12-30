import assert from 'node:assert/strict';
import { randomUUID as id } from 'node:crypto';
import { test } from 'node:test';
import {
  hash, submitRequest, verifyEvidence, type Grant, type Query, type WorkItemEvidence,
} from '../../src/lib/oauth/v1/work-item-evidence.js';

test('the displayed choice, activation, grant, source and durable material lock must all agree', async () => {
  const loginRef = id(), activationId = id(), transitionId = id(), domainId = id(), materialLockId = id();
  const q: Query = { challenge: hash(id()), sub: id(), clientId: id(), domainId,
    purpose: 'submit', loginRef, activationId, transitionId };
  const item = { activationId, transitionId, instanceId: id(), definitionVersionId: id(), visitId: id(),
    stateVersion: 3, effect: 'RETURN' as const, entityId: id(), revision: '8', sha256: hash(id()),
    submissionDigest: hash(id()), questionSha256: hash(id()) };
  const expiresAt = Math.floor(Date.now() / 1000) + 30;
  const grant: Grant = { ...q, grant_epoch: 7, expiresAt, allowed: true, option: item };
  const action_digest = hash(JSON.stringify(['hwi/1', domainId, q.sub, '7', item.instanceId,
    item.definitionVersionId, item.visitId, activationId, '3', transitionId, item.effect,
    item.entityId, item.revision, item.sha256, item.submissionDigest]));
  const interactionRef = id(), idempotencyKey = id(), state = hash(id());
  const body = { domainId, activationId, transitionId, expectedStateVersion: 3,
    action_digest, materialLockId, interactionRef };
  const input = submitRequest.parse({ loginRef, body, idempotencyKey });
  const readers: WorkItemEvidence = {
    async withGrant() { throw new Error('unexpected'); },
    async login() { return { loginRef, stateSha256: state, sessionBound: true, expiresAt }; },
    async interaction() {
      return { loginRef, interactionRef, challenge: hash(id()), questionSha256: item.questionSha256,
        activationId, transitionId, expectedStateVersion: 3, idempotencyKey, action_digest,
        explicit: true, sameOrigin: true, csrfVerified: true, expiresAt };
    },
    async material() {
      return { materialLockId, domainId, activationId, entityId: item.entityId,
        revision: item.revision, sha256: item.sha256, action_digest, idempotencyKey, state: 'held_until_reconciled' };
    },
  };
  const result = await verifyEvidence(readers, input, q, grant, state);
  assert.equal(result.confirmation?.material_lock_id, materialLockId);
  assert.equal(result.confirmation?.submission_digest, item.submissionDigest);
  assert.equal(result.until, expiresAt);
  assert(!submitRequest.safeParse({ ...input, body: { ...body, materialLockId: materialLockId.replace(/[a-f0-9]/g, '0') } }).success);
  await assert.rejects(verifyEvidence(readers, { ...input, body: { ...body, materialLockId: null } }, q, grant, state));
  await assert.rejects(verifyEvidence(readers, input, q, grant, hash(id())));
  for (const delta of [{ challenge: hash(id()) }, { grant_epoch: 8 }, { clientId: id() },
    { option: { ...item, revision: '9' } }, { option: { ...item, visitId: id() } }]) {
    await assert.rejects(verifyEvidence(readers, input, q, { ...grant, ...delta }, state));
  }
  for (const delta of [{ materialLockId: id() }, { revision: '9' }, { idempotencyKey: id() }]) {
    await assert.rejects(verifyEvidence({ ...readers, async material(...args) {
      return { ...await readers.material(...args), ...delta };
    } }, input, q, grant, state));
  }
  for (const delta of [{ loginRef: id() }, { questionSha256: hash(id()) }, { expectedStateVersion: 4 }]) {
    await assert.rejects(verifyEvidence({ ...readers, async interaction(...args) {
      return { ...await readers.interaction(...args), ...delta };
    } }, input, q, grant, state));
  }
});
