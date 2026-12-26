import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { getV1AudienceDefinitions, verifyRuntimeSnapshot } from '../../src/lib/oauth/v1/contract.js';
import { planV1GrantMigration } from '../../src/lib/oauth/v1/grant-migration.js';
import { registryRow } from '../../src/lib/oauth/v1/trace-migration.js';
import { trace } from '../../src/lib/oauth/v1/trace-fence.js';

const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

test('ACC-AWTA-001: recomputed outer checksums cannot substitute a manifest, source, registry, stage or version', () => {
  const baseline = JSON.parse(fs.readFileSync('generated/minimal-auth-v1/runtime-contract.json', 'utf8'));
  verifyRuntimeSnapshot(baseline);
  const rows = baseline.payload.audienceRegistry.audiences;
  assert.equal(rows.length, 18);
  assert.equal(sha(rows.slice(0, 16)), '7a3c97d3e7331933239f73a563cc7dc9fe45c0f6753ba0b66d74379142b0819b');
  assert.equal(sha(rows.slice(0, 17)), '9832fed95e2b6f8e229bdf64c5e17f2792869ad493910d83f0e1eb79368ec274');
  const spec = fs.readFileSync('docs/specs/AUTH_WORKFLOW_TRACE_ACCESS_V1.md', 'utf8');
  assert.deepEqual(rows[17], JSON.parse(spec.split('```json\n')[1].split('\n```')[0]));
  for (const edit of [
    (p: any) => { p.sourceBundleDigest = '0'.repeat(64); },
    (p: any) => { p.reviewedSourceGitCommit = '0'.repeat(40); },
    (p: any) => { p.manifest.timing.machine_access_ttl_seconds++; },
    (p: any) => { p.manifest.lifecycle.contract_bundle_freeze.frozen = false; },
    (p: any) => { p.manifest.audience_registry_version = '1.16.0'; },
    (p: any) => { p.audienceRegistry.registry_version = '1.17.0'; },
    (p: any) => { p.audienceRegistry.audiences[17].human_access_enabled = true; },
    (p: any) => { p.audienceRegistry.audiences[17].registered_scopes.push('trace.admin'); },
    (p: any) => { p.audienceRegistry.audiences[0].accepted_principal_types.pop(); },
    (p: any) => { p.contractVersion = '1.17.0'; },
    (p: any) => { p.contractVersion = '1.16.0'; p.audienceRegistry.audiences.splice(16, 1); },
  ]) {
    const candidate = structuredClone(baseline);
    edit(candidate.payload);
    candidate.runtimeDigest = sha(candidate.payload);
    assert.throws(() => verifyRuntimeSnapshot(candidate));
  }
});

test('ACC-AWTA-008: legacy arrays neither register nor grant Trace; standalone V1 grant is retained', () => {
  const registry = getV1AudienceDefinitions().filter(r => r.audienceId === trace);
  const customer = { id: 'fixture', clientId: 'fixture', allowedResources: [], allowedScopes: [], existingGrants: [] };
  const old = planV1GrantMigration(registry, [], [{ ...customer, allowedResources: [trace] },
    { ...customer, allowedScopes: ['trace.inspect'] }]);
  assert.equal(old.issues.length, 2);
  assert.equal(old.audienceCreates.length + old.grantCreates.length, 0);
  const registered = registryRow();
  const current = { ...customer, existingGrants: [{ audienceId: trace, version: 7, scopes: ['trace.inspect'] }] };
  const plan = planV1GrantMigration(registry, [registered], [current]);
  assert.equal(plan.issues.length + plan.audienceCreates.length + plan.grantCreates.length, 0);
  assert.equal(planV1GrantMigration(registry, [{ ...registered, version: 2 }], [current]).issues.length, 1);
  assert.ok(planV1GrantMigration(registry, [registered], [{
    ...current, existingGrants: [...current.existingGrants, ...current.existingGrants],
  }]).issues.length);
});
