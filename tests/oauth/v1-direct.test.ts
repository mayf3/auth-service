import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { hashClientSecret } from '../../src/lib/oauth/secret.js';
import {
  authorizeV1DirectToken,
  issueV1DirectToken,
  type V1DirectDatabase,
} from '../../src/lib/oauth/v1/direct.js';
import { getV1AudienceDefinitions } from '../../src/lib/oauth/v1/contract.js';
import { verifyV1DirectMachineToken } from '../../src/lib/oauth/v1/signer.js';
import { resetWorkflowKeyringForTests } from '../../src/lib/oauth/workflow-keyring.js';
import {
  configureKeyringEnv,
  generateTestKeyPair,
  clearKeyringEnv,
} from './_workflow-test-keys.js';

const secret = 'test-secret-' + crypto.randomUUID().slice(0,8);

function database(overrides: Record<string, unknown> = {}): V1DirectDatabase {
  const audience = getV1AudienceDefinitions().find((item) => item.audienceId === 'svc-workflow')!;
  const client = {
    id: '30000000-0000-4000-8000-000000000001',
    clientId: 'v1-direct-test-client',
    machinePrincipalId: '20000000-0000-4000-8000-000000000001',
    secretHash: hashClientSecret(secret),
    status: 'active' as const,
    principal: {
      id: '20000000-0000-4000-8000-000000000001',
      principalType: 'agent' as const,
      agentId: 'v1-direct-agent',
      ownerUserId: '10000000-0000-4000-8000-000000000001',
      status: 'active' as const,
    },
    accessGrants: [{
      audienceId: audience.audienceId,
      scopes: ['workflow.execute', 'workflow.read'],
      version: 1,
      audience: {
        audienceId: audience.audienceId,
        resourceService: audience.resourceService,
        scopeNamespace: audience.scopeNamespace,
        acceptedPrincipalTypes: [...audience.acceptedPrincipalTypes],
        registeredScopes: [...audience.registeredScopes],
        humanAccessEnabled: audience.humanAccessEnabled,
        machineAccessEnabled: audience.machineAccessEnabled,
        delegatedAccessEnabled: audience.delegatedAccessEnabled,
        status: audience.status,
        freezeReady: audience.freezeReady,
        version: 1,
      },
    }],
    ...overrides,
  };
  return { machineClient: { findUnique: async () => client as never } };
}

const request = {
  clientId: 'v1-direct-test-client',
  clientSecret: secret,
  resource: 'svc-workflow',
  scope: 'workflow.read workflow.execute',
};

test('V1 Direct authorization binds Principal, Client, Audience, and exact requested scopes', async () => {
  const result = await authorizeV1DirectToken(request, database());
  assert.deepEqual(result, {
    principalId: '20000000-0000-4000-8000-000000000001',
    principalType: 'agent',
    agentId: 'v1-direct-agent',
    clientId: 'v1-direct-test-client',
    audience: 'svc-workflow',
    scope: 'workflow.execute workflow.read',
  });
});

test('V1 Direct rejects missing grants and partial authorization without downscope', async () => {
  await assert.rejects(
    authorizeV1DirectToken(request, database({ accessGrants: [] })),
    (error: any) => error.message === 'invalid_scope' && error.statusCode === 400,
  );
  const db = database();
  const original = await db.machineClient.findUnique({});
  original!.accessGrants[0].scopes = ['workflow.read'];
  await assert.rejects(
    authorizeV1DirectToken(request, { machineClient: { findUnique: async () => original } }),
    (error: any) => error.message === 'invalid_scope' && error.category === 'requested_scope_not_granted',
  );
});

test('V1 Direct returns the same external error for missing Client and bad secret', async () => {
  const missing: V1DirectDatabase = { machineClient: { findUnique: async () => null } };
  for (const promise of [
    authorizeV1DirectToken(request, missing),
    authorizeV1DirectToken({ ...request, clientSecret: 'wrong' }, database()),
  ]) {
    await assert.rejects(
      promise,
      (error: any) => error.message === 'invalid_client' && error.statusCode === 401,
    );
  }
});

test('V1 Direct authorizes Service profile on svc-workflow and rejects it on Agent-only adc-v2', async () => {
  const base = database();
  const client = await base.machineClient.findUnique({});
  client!.principal = {
    ...client!.principal,
    principalType: 'service',
    agentId: null,
    ownerUserId: null,
  };
  const serviceResult = await authorizeV1DirectToken(request, { machineClient: { findUnique: async () => client } });
  assert.deepEqual(serviceResult, {
    principalId: '20000000-0000-4000-8000-000000000001',
    principalType: 'service',
    agentId: null,
    clientId: 'v1-direct-test-client',
    audience: 'svc-workflow',
    scope: 'workflow.execute workflow.read',
  });

  const adcAudience = getV1AudienceDefinitions().find((item) => item.audienceId === 'adc-v2')!;
  client!.accessGrants = [{
    audienceId: adcAudience.audienceId,
    scopes: ['adc.read'],
    version: 1,
    audience: {
      audienceId: adcAudience.audienceId,
      resourceService: adcAudience.resourceService,
      scopeNamespace: adcAudience.scopeNamespace,
      acceptedPrincipalTypes: [...adcAudience.acceptedPrincipalTypes],
      registeredScopes: [...adcAudience.registeredScopes],
      humanAccessEnabled: adcAudience.humanAccessEnabled,
      machineAccessEnabled: adcAudience.machineAccessEnabled,
      delegatedAccessEnabled: adcAudience.delegatedAccessEnabled,
      status: adcAudience.status,
      freezeReady: adcAudience.freezeReady,
      version: 1,
    },
  }];
  await assert.rejects(
    authorizeV1DirectToken(
      { ...request, resource: 'adc-v2', scope: 'adc.read' },
      { machineClient: { findUnique: async () => client } },
    ),
    (error: any) => error.message === 'invalid_target'
      && error.category === 'audience_profile_not_accepted',
  );
});

test('V1 Direct fails unavailable when database Audience differs from frozen registry', async () => {
  const base = database();
  const client = await base.machineClient.findUnique({});
  client!.accessGrants[0].audience.scopeNamespace = 'wrong';
  await assert.rejects(
    authorizeV1DirectToken(request, { machineClient: { findUnique: async () => client } }),
    (error: any) => error.message === 'temporarily_unavailable' && error.statusCode === 503,
  );
});

// ---- Ownerless Agent principal coverage (AUTH_SERVICE_OWNERLESS_AGENT_PRINCIPAL_V1) ----
// Existing cases above are untouched; ownerful regression stays covered by the
// first case (AC2). Cases below add AC1/AC3-AC7 ownerless behavior.

async function ownerlessDatabase(): Promise<V1DirectDatabase> {
  const base = database();
  const client = await base.machineClient.findUnique({});
  const ownerless = { ...client!, principal: { ...client!.principal, ownerUserId: null } };
  return { machineClient: { findUnique: async () => ownerless as never } };
}

test('V1 Direct authorizes an ownerless agent with valid secret and grant (AC1)', async () => {
  const result = await authorizeV1DirectToken(request, await ownerlessDatabase());
  assert.deepEqual(result, {
    principalId: '20000000-0000-4000-8000-000000000001',
    principalType: 'agent',
    agentId: 'v1-direct-agent',
    clientId: 'v1-direct-test-client',
    audience: 'svc-workflow',
    scope: 'workflow.execute workflow.read',
  });
});

test('V1 Direct issues an RS256 token for an ownerless agent with no owner claim (AC1/AC7)', async () => {
  const key = generateTestKeyPair('v1-direct-ownerless-test-key');
  configureKeyringEnv({ activeKid: key.kid, activePrivateKeyPem: key.privateKeyPem });
  resetWorkflowKeyringForTests();
  try {
    const issued = await issueV1DirectToken(request, await ownerlessDatabase());
    assert.equal(issued.token_type, 'Bearer');
    const header = jwt.decode(issued.access_token, { complete: true }) as {
      header: { alg: string; kid: string };
    };
    assert.equal(header.header.alg, 'RS256');
    assert.equal(header.header.kid, 'v1-direct-ownerless-test-key');
    const raw = jwt.decode(issued.access_token) as Record<string, unknown>;
    assert.equal('owner_user_id' in raw, false);
    const claims = verifyV1DirectMachineToken(issued.access_token, 'svc-workflow');
    assert.equal(claims.principal_type, 'agent');
    assert.equal(claims.agent_id, 'v1-direct-agent');
    assert.equal(claims.sub, '20000000-0000-4000-8000-000000000001');
    assert.equal(claims.aud, 'svc-workflow');
    assert.equal(claims.scope, 'workflow.execute workflow.read');
    assert.equal('owner_user_id' in claims, false);
    assert.deepEqual(
      Object.keys(claims).filter((name) => name.toLowerCase().includes('owner')),
      [],
      'no fake owner claim in any form',
    );
  } finally {
    clearKeyringEnv();
    resetWorkflowKeyringForTests();
  }
});

test('V1 Direct still rejects agents missing agent_id regardless of owner (AC3)', async () => {
  for (const ownerUserId of ['10000000-0000-4000-8000-000000000001', null]) {
    for (const agentId of [null, '']) {
      const base = database();
      const client = await base.machineClient.findUnique({});
      const broken = { ...client!, principal: { ...client!.principal, agentId, ownerUserId } };
      await assert.rejects(
        authorizeV1DirectToken(request, { machineClient: { findUnique: async () => broken as never } }),
        (error: any) => error.message === 'invalid_client'
          && error.category === 'agent_profile_invalid'
          && error.statusCode === 401,
      );
    }
  }
});

test('V1 Direct still rejects Service principals carrying agent_id (AC4)', async () => {
  const base = database();
  const client = await base.machineClient.findUnique({});
  const service = {
    ...client!,
    principal: {
      ...client!.principal,
      principalType: 'service' as const,
      agentId: 'v1-direct-agent',
      ownerUserId: null,
    },
  };
  await assert.rejects(
    authorizeV1DirectToken(request, { machineClient: { findUnique: async () => service as never } }),
    (error: any) => error.message === 'invalid_client'
      && error.category === 'service_profile_invalid'
      && error.statusCode === 401,
  );
});

test('ownerless agent with invalid secret fails on credential_invalid, not the profile gate (AC5)', async () => {
  await assert.rejects(
    authorizeV1DirectToken({ ...request, clientSecret: 'wrong-secret' }, await ownerlessDatabase()),
    (error: any) => error.message === 'invalid_client'
      && error.category === 'credential_invalid'
      && error.statusCode === 401,
  );
});

test('ownerless agent with valid secret but no grant fails on machine_grant_missing (AC6)', async () => {
  const base = await ownerlessDatabase();
  const client = await base.machineClient.findUnique({});
  const noGrant = { ...client!, accessGrants: [] };
  await assert.rejects(
    authorizeV1DirectToken(request, { machineClient: { findUnique: async () => noGrant as never } }),
    (error: any) => error.message === 'invalid_scope'
      && error.category === 'machine_grant_missing'
      && error.statusCode === 400,
  );
});
