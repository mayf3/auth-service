import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import {
  getV1AudienceDefinitions,
  initializeAuthContract,
  resetAuthContractForTests,
} from '../../src/lib/oauth/v1/contract.js';
import {
  signV1DirectMachineToken,
  verifyV1DirectMachineToken,
} from '../../src/lib/oauth/v1/signer.js';
import { resetWorkflowKeyringForTests } from '../../src/lib/oauth/workflow-keyring.js';
import {
  clearKeyringEnv,
  configureKeyringEnv,
  generateTestKeyPair,
} from './_workflow-test-keys.js';

const originalEnv = { ...process.env };

beforeEach(() => {
  const key = generateTestKeyPair('svc-workflow-service-test-key');
  configureKeyringEnv({ activeKid: key.kid, activePrivateKeyPem: key.privateKeyPem });
  resetWorkflowKeyringForTests();
  resetAuthContractForTests();
  initializeAuthContract('v1');
});

afterEach(() => {
  clearKeyringEnv();
  resetWorkflowKeyringForTests();
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  Object.assign(process.env, originalEnv);
});

test('svc-workflow accepts both agent and service principals in v1.16.0 contract', () => {
  const wf = getV1AudienceDefinitions().find((a) => a.audienceId === 'svc-workflow');
  assert.ok(wf, 'svc-workflow audience must exist');
  assert.deepEqual([...wf.acceptedPrincipalTypes], ['agent', 'service']);
  assert.ok(wf.registeredScopes.includes('workflow.execute'));
});

test('signV1DirectMachineToken signs and verifies a SERVICE token for svc-workflow', () => {
  const signed = signV1DirectMachineToken({
    principalId: 'b0000000-0000-4000-8000-000000000001',
    principalType: 'service',
    agentId: null,
    clientId: 'mc_svc_workflow_followup_test',
    audience: 'svc-workflow',
    scope: 'workflow.execute',
  });

  const verified = verifyV1DirectMachineToken(signed.token, 'svc-workflow');
  assert.equal(verified.principal_type, 'service');
  assert.equal(verified.aud, 'svc-workflow');
  assert.equal(verified.scope, 'workflow.execute');
  assert.equal(verified.client_id, 'mc_svc_workflow_followup_test');
  assert.equal('agent_id' in verified, false);
});

test('signV1DirectMachineToken rejects SERVICE token with non-null agentId for svc-workflow', () => {
  assert.throws(
    () =>
      signV1DirectMachineToken({
        principalId: 'b0000000-0000-4000-8000-000000000001',
        principalType: 'service',
        agentId: 'agt_should_not_exist',
        clientId: 'mc_svc_workflow_followup_test',
        audience: 'svc-workflow',
        scope: 'workflow.execute',
      }),
    /Service token cannot contain agent_id/,
  );
});
