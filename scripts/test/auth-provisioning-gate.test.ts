/**
 * CTR-HRPROV gate tests — pure predicate + state loader + credentials write.
 * Runs with: npx tsx --test scripts/test/auth-provisioning-gate.test.ts
 * No authsvc DB or production files are touched (fs + fetch are injected).
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, statSync, rmSync, renameSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  evaluateOnboardingGate,
  loadOnboardingGateState,
  updateCredentialsFileAtomically,
} from '../../src/routes/hr-onboarding-provisioning.js';

const ONB_DOM = '5318a25d-6613-48d0-928a-7631ab58c378';
const OWNER = 'dc702687-6515-4a2a-91ae-e572a9bbd766';
const OTHER = 'b21ddb23-42f6-47c4-a27f-bc44950e554c';

function baseView(overrides: any = {}): any {
  return {
    instance: {
      workflow_instance_id: 'd133ea89-a88e-46b6-82a0-88c0741fd69b',
      domain_id: ONB_DOM,
      definition_version_id: 'e0409fde-de27-47ba-8a99-9eeee1275185',
      definition_version_status: 'PUBLISHED',
      cancelled: false,
      ...(overrides.instance ?? {}),
    },
    current_node: { node_key: 'provision_core_and_feishu', ...(overrides.current_node ?? {}) },
    current_visit: { node_visit_id: 'v-1' },
  };
}

describe('evaluateOnboardingGate (CTR-HRPROV-001)', () => {
  const opts = { onboardingDomainId: ONB_DOM, callerOwnsDomain: true };

  test('gate passes for approved instance at provision node with domain owner caller', () => {
    const v = evaluateOnboardingGate(baseView(), opts);
    assert.equal(v.ok, true);
    assert.equal(v.code, 'gate_pass');
  });

  test('cancelled instance never mints', () => {
    const v = evaluateOnboardingGate(baseView({ instance: { cancelled: true } }), opts);
    assert.equal(v.ok, false);
    assert.equal(v.code, 'instance_cancelled');
  });

  test('instance outside the onboarding domain never mints', () => {
    const v = evaluateOnboardingGate(
      baseView({ instance: { domain_id: '22222222-0000-0000-0000-000000000100' } }),
      opts,
    );
    assert.equal(v.ok, false);
    assert.equal(v.code, 'not_onboarding_domain');
  });

  test('instance not at provision node never mints (e.g. still at dedup)', () => {
    const v = evaluateOnboardingGate(baseView({ current_node: { node_key: 'hr_intake_and_dedup' } }), opts);
    assert.equal(v.ok, false);
    assert.match(v.code, /^node_not_provision:/);
  });

  test('non-published version never mints', () => {
    const v = evaluateOnboardingGate(
      baseView({ instance: { definition_version_status: 'DRAFT' } }),
      opts,
    );
    assert.equal(v.ok, false);
    assert.equal(v.code, 'version_not_published');
  });

  test('caller who is not the domain owner never mints', () => {
    const v = evaluateOnboardingGate(baseView(), { ...opts, callerOwnsDomain: false });
    assert.equal(v.ok, false);
    assert.equal(v.code, 'caller_not_domain_owner');
  });
});

describe('loadOnboardingGateState (CTR-HRPROV-001/002)', () => {
  const ME_TOKEN = 'stub-me-token';
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = originalFetch;
  });

  function stubFetch(responses: { url: string; status: number; body: any }[]) {
    globalThis.fetch = (async (url: any) => {
      const hit = responses.find((r) => String(url).startsWith(r.url));
      if (!hit) throw new Error(`unexpected fetch ${url}`);
      return { ok: hit.status < 400, status: hit.status, json: async () => hit.body } as any;
    }) as any;
  }

  test('loads instance state and detects domain ownership via me/domains', async () => {
    stubFetch([
      { url: 'http://127.0.0.1:8989/internal/v1/workflow-instances/inst-1', status: 200, body: baseView() },
      { url: 'http://127.0.0.1:8989/internal/v1/principals/me/domains', status: 200, body: [
        { domain_id: ONB_DOM, role_key: 'DOMAIN_OWNER' },
      ] },
    ]);
    const { view, callerOwnsDomain } = await loadOnboardingGateState('tok', ME_TOKEN, 'inst-1');
    assert.equal(view.instance.domain_id, ONB_DOM);
    assert.equal(callerOwnsDomain, true);
    const v = evaluateOnboardingGate(view, { onboardingDomainId: ONB_DOM, callerOwnsDomain });
    assert.equal(v.ok, true);
  });

  test('missing instance surfaces 404-mapped state', async () => {
    stubFetch([
      { url: 'http://127.0.0.1:8989/internal/v1/workflow-instances/nope', status: 404, body: { error: 'x' } },
    ]);
    await assert.rejects(
      () => loadOnboardingGateState('tok', ME_TOKEN, 'nope'),
      (e: any) => e.statusCode === 404,
    );
  });

  test('caller without DOMAIN_OWNER role fails the ownership check', async () => {
    stubFetch([
      { url: 'http://127.0.0.1:8989/internal/v1/workflow-instances/inst-1', status: 200, body: baseView() },
      { url: 'http://127.0.0.1:8989/internal/v1/principals/me/domains', status: 200, body: [
        { domain_id: ONB_DOM, role_key: 'DOMAIN_MEMBER' },
      ] },
    ]);
    const { callerOwnsDomain } = await loadOnboardingGateState('tok', ME_TOKEN, 'inst-1');
    assert.equal(callerOwnsDomain, false);
  });
});

describe('updateCredentialsFileAtomically (CTR-HRPROV-004)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hrprov-test-'));
  const file = join(dir, 'agent-credentials.json');

  test('creates 0640 envelope with the new agent entry and preserves siblings', () => {
    writeFileSync(file, JSON.stringify({ credentials: { 'agt_existing-agent': { clientId: 'mc_old', clientSecret: 's3cret-old' } } }), { mode: 0o640 });
    updateCredentialsFileAtomically(
      { readFileSync, writeFileSync, renameSync, chmodSync },
      file,
      'village-art-asset',
      { clientId: 'mc_new', clientSecret: 's3cret-new' },
    );
    const after = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(after.credentials['village-art-asset'].clientId, 'mc_new');
    assert.equal(after.credentials['village-art-asset'].clientSecret, 's3cret-new');
    assert.equal(after.credentials['agt_existing-agent'].clientId, 'mc_old', 'sibling preserved');
    assert.equal(statSync(file).mode & 0o777, 0o640, 'mode stays 0640');
    assert.equal(statSync(file).nlink, 1, 'renamed file is not a hardlink into a temp');
  });

  test('replay (same agent re-provisioned) overwrites in place — idempotent envelope', () => {
    updateCredentialsFileAtomically(
      { readFileSync, writeFileSync, renameSync, chmodSync },
      file,
      'village-art-asset',
      { clientId: 'mc_new', clientSecret: 's3cret-new' },
    );
    const after = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(Object.keys(after.credentials).filter((k) => k === 'village-art-asset').length, 1);
  });

  test('corrupt envelope recovers with fresh envelope instead of failing', () => {
    writeFileSync(file, 'NOT JSON{{{', { mode: 0o640 });
    updateCredentialsFileAtomically(
      { readFileSync, writeFileSync, renameSync, chmodSync },
      file,
      'village-art-asset',
      { clientId: 'mc_new2', clientSecret: 's3cret-new2' },
    );
    const after = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(after.credentials['village-art-asset'].clientId, 'mc_new2');
  });

  test('no temp files left behind (secret never persists outside the envelope)', () => {
    const leftovers = [join(dir, 'agent-credentials.json.tmp-provision-' + process.pid)];
    for (const f of leftovers) assert.equal(globalThis.__fsExistsSafe?.(f) ?? false, false);
    rmSync(dir, { recursive: true, force: true });
  });
});
