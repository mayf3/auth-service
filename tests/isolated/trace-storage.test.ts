import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { generateClientSecret, hashClientSecret } from '../../src/lib/oauth/secret.js';
import { getV1AudienceDefinitions } from '../../src/lib/oauth/v1/contract.js';
import { applyTraceChange, planTraceChange, readTraceReceipt, type Deployment } from '../../src/lib/oauth/v1/trace-migration.js';
import { canonical, digest, oldTicketsDrained, trace, verifyFence } from '../../src/lib/oauth/v1/trace-fence.js';
import { change, provision, bootstrapApproval, auditMigration } from '../../tests/isolated/trace-provision.js';
import { lab } from '../../tests/isolated/trace-lab.js';

const git = (ref: string) => execFileSync('git', ref === 'HEAD' ? ['rev-parse', ref] : ['show', ref],
  { encoding: 'utf8' }).trim();
const older = '661b121a1ca7c43166c58ab7e806912a28b4255b';
const first = 'prisma/migrations/20261219000100_svc_workflow_accept_service_principal/migration.sql';
const repair = 'prisma/migrations/20261219000200_svc_workflow_repair_version_1/migration.sql';
const read = ['trace.inspect'];
const full = ['trace.causal.read', 'trace.inspect', 'trace.payload.read', 'trace.session.full'];

test('ACC-AWTA-004/006/007 single-use closure, serial grant history, transaction rollback and lost replies',
  { timeout: 120000 }, async t => {
    const owned = lab();
    let closed = true;
    try {
      const env: Deployment = { source: git('HEAD'), tenantId: 'test', environmentId: 'storage',
        database: await owned.setup(), identify: tx => owned.identity(tx, 'wti_writer') };
      const clients = await provision(owned, env, () => closed);
      const id = clients.reader.clientId;
      const plan = (op: 'CREATE'|'REPLACE'|'REVOKE', scopes: string[]) =>
        planTraceChange(owned.node, env, change(env, op, id, scopes));
      const approval = (p: Awaited<ReturnType<typeof plan>>) => bootstrapApproval(owned, p, () => closed);
      const mutate = async (op: 'CREATE'|'REPLACE'|'REVOKE', scopes: string[]) => {
        const p = await plan(op, scopes);
        await auditMigration(owned, env, p, approval(p));
      };
      const current = async () => owned.verifier.machineAccessGrant.findFirst({ where: {
        machineClient: { clientId: id }, audienceId: trace }, select: { version: true, scopes: true } });
      const count = () => owned.verifier.grantChangeAudit.count({ where: { clientId: id } });
      await t.test('exact registration readback, no generic update and no alternate deployment', async () => {
        const p = await planTraceChange(owned.node, env, change(env, 'REGISTER', null, []));
        const a = approval(p);
        const before = await current();
        assert.deepEqual(p.before, p.after);
        assert.equal((await auditMigration(owned, env, p, a)).replay, false);
        assert.equal((await auditMigration(owned, env, p, a)).replay, true);
        assert.deepEqual(await current(), before);
        await assert.rejects(planTraceChange(owned.node, { ...env, database: digest(null) },
          change(env, 'REGISTER', null, [])));
      });
      await t.test('forged, stale, non-canonical, duplicate and role-rebound records never change rights', async () => {
        const p = await plan('REPLACE', read);
        const a = approval(p);
        const raw = JSON.parse(a.fence);
        const verify = (bytes: string) => verifyFence(p, bytes, a.trust, Date.now());
        verify(a.fence);
        for (const [key, value] of Object.entries({ changeId: randomUUID(), tenantId: 'other',
          environmentId: 'other', operation: 'REVOKE', planDigest: digest(null),
          closedEpoch: randomUUID(), closureDigest: digest(null), unknown: false })) {
          assert.throws(() => verify(canonical({ ...raw, body: { ...raw.body, [key]: value } })));
        }
        assert.throws(() => verify(a.fence.replace('{"body":', '{"kind":"FENCE","body":')));
        assert.throws(() => verify(a.fence + '\n'));
        assert.throws(() => verifyFence(p, a.fence, { ...a.trust, signerKeyId: 'other' }, Date.now()));
        assert.throws(() => verifyFence(p, a.fence, a.trust, Number(raw.body.expiresAt)));
        assert.throws(() => verifyFence(p, a.fence, a.trust, Number(raw.body.issuedAt) - 1));
        const initial = await count();
        closed = false;
        await assert.rejects(applyTraceChange(owned.node, env, p, a));
        closed = true;
        assert.equal(initial, await count());
        assert.deepEqual(await current(), { version: 1, scopes: full });
        assert.equal(oldTicketsDrained(10, [670, 701]), false);
        assert.equal(oldTicketsDrained(10, [671, 701]), true);
        assert.equal(oldTicketsDrained(10, []), false);
      });
      await t.test('competing prestate, no-op audit, exact lost-commit replay and changed command conflict', async () => {
        const p = await plan('REPLACE', read);
        const a = approval(p);
        const alternate = await plan('REPLACE', ['trace.causal.read']);
        const b = approval(alternate);
        const races = await Promise.allSettled([
          applyTraceChange(owned.node, env, p, a), applyTraceChange(owned.node, env, alternate, b),
        ]);
        assert.equal(races.filter(x => x.status === 'fulfilled').length, 1);
        const [winner, certificate] = races[0].status === 'fulfilled' ? [p, a] as const : [alternate, b] as const;
        assert.ok(await readTraceReceipt(owned.node, env, winner, certificate.fence));
        assert.equal((await applyTraceChange(owned.node, env, winner, certificate)).replay, true);
        const changed = { ...winner, operatorId: 'other' };
        await assert.rejects(applyTraceChange(owned.node, env, changed, approval(changed)));
        assert.equal((await current())!.version, 2);
        await mutate('REPLACE', winner.scopes);
        assert.equal((await current())!.version, 2);
        await mutate('REPLACE', full);
        assert.equal((await current())!.version, 3);
        assert.equal((await applyTraceChange(owned.node, env, winner, certificate)).replay, true);
        assert.deepEqual((await current())!.scopes, full);
      });
      await t.test('out-of-band restoration cannot issue against a mismatched receipt', async () => {
        process.env.JWT_SECRET = randomBytes(32).toString('hex');
        const { authorizeV1DirectToken } = await import('../../src/lib/oauth/v1/direct.js');
        const verify = (db: object = owned.verifier) => authorizeV1DirectToken({
          resource: trace, clientId: id, clientSecret: clients.reader.secret, scope: 'trace.inspect',
        }, db as any);
        await verify();
        await assert.rejects(owned.node.$transaction(async tx => {
          await tx.machineAccessGrant.updateMany({
            where: { machineClient: { clientId: id } }, data: { version: 1 },
          });
          await assert.rejects(verify(tx), { category: 'trace_audit_mismatch' });
          throw new Error('rollback-only corruption fixture');
        }), /rollback-only corruption fixture/);
        await verify();
      });
      await t.test('audit failure rolls back; a deleted version cannot authorize a later incarnation', async () => {
        owned.sql('REVOKE INSERT ON auth_security_audits FROM wti_writer');
        const before = await count();
        try { await assert.rejects(mutate('REVOKE', [])); }
        finally { owned.sql('GRANT INSERT ON auth_security_audits TO wti_writer'); }
        assert.equal(await count(), before);
        assert.deepEqual(await current(), { version: 3, scopes: full });
        await mutate('REVOKE', []);
        assert.equal(await current(), null);
        await mutate('REVOKE', []);
        await mutate('CREATE', read);
        const stale = await plan('REPLACE', full);
        const signed = approval(stale);
        await mutate('REVOKE', []);
        await mutate('CREATE', read);
        await assert.rejects(applyTraceChange(owned.node, env, stale, signed));
        assert.deepEqual(await current(), { version: 1, scopes: read });
        owned.sql("UPDATE machine_clients SET status='revoked', revoked_at=now() WHERE client_id='" + id + "'");
        await assert.rejects(plan('REPLACE', full));
        await mutate('REVOKE', []);
        assert.equal(await current(), null);
        assert.equal(owned.sql("SELECT count(*) FROM grant_change_audits WHERE change_type='revoke' AND after_value IS NOT NULL"), '0');
        assert.throws(() => owned.sql('DELETE FROM grant_change_audits'));
      });
    } finally { await owned.close(); }
  });

for (const old of [true, false]) {
  test('ACC-AWTA-008 SERVICE issuance and repair, original version bump = ' + old, { timeout: 120000 }, async () => {
    const owned = lab();
    try {
      await owned.setup();
      const row = getV1AudienceDefinitions().find(d => d.audienceId === 'svc-workflow')!;
      await owned.node.authAudience.create({ data: { ...row, acceptedPrincipalTypes: ['agent'],
        registeredScopes: [...row.registeredScopes] } });
      const clientSecret = generateClientSecret();
      const clientId = 'mc_' + randomBytes(18).toString('base64url');
      await owned.node.machineClient.create({ data: {
        principal: { create: { principalType: 'service' } }, clientId, allowedResources: [], allowedScopes: [],
        secretHash: hashClientSecret(clientSecret), accessGrants: {
          create: { audienceId: 'svc-workflow', scopes: ['workflow.execute'] },
        },
      } });
      process.env.JWT_SECRET = randomBytes(32).toString('hex');
      const direct = await import('../../src/lib/oauth/v1/direct.js');
      const authorize = () => direct.authorizeV1DirectToken({
        clientId, clientSecret, resource: 'svc-workflow', scope: 'workflow.execute',
      }, owned.verifier as any);
      const state = () => owned.verifier.authAudience.findUniqueOrThrow({ where: { audienceId: 'svc-workflow' } });
      await assert.rejects(authorize());
      owned.sql(git((old ? older : 'HEAD') + ':' + first));
      assert.equal((await state()).version, old ? 2 : 1);
      if (old) await assert.rejects(authorize(), { category: 'audience_registry_mismatch:version' });
      else assert.equal((await authorize()).principalType, 'service');
      owned.sql(git('HEAD:' + repair));
      assert.equal((await state()).version, 1);
      assert.deepEqual((await state()).acceptedPrincipalTypes, ['agent', 'service']);
      assert.equal((await authorize()).principalType, 'service');
    } finally { await owned.close(); }
  });
}
