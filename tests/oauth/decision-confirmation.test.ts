import assert from 'node:assert/strict';
import http from 'node:http';
import test, { afterEach, beforeEach } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import {
  DECISION_CONFIRMATION_TOKEN_USE,
  WORKFLOW_DECISION_AUDIENCE,
  WORKFLOW_DECISION_HUMAN_TOKEN_USE,
  WORKFLOW_DECISION_SCOPES,
  signV1DecisionConfirmationProof,
  signV1WorkflowDecisionHumanToken,
  verifyAnyRegisteredV1HumanAccessToken,
  verifyV1DecisionConfirmationProof,
} from '../../src/lib/oauth/v1/decision-confirmation.js';
import {
  initializeV1TokenIssuer,
  signV1DirectMachineToken,
  signV1HumanAccessToken,
} from '../../src/lib/oauth/v1/signer.js';
import { resetWorkflowKeyringForTests } from '../../src/lib/oauth/workflow-keyring.js';
import { createDecisionConfirmationRouter } from '../../src/routes/decision-confirmations.js';
import { OAuthHttpError } from '../../src/utils/http-error.js';
import {
  clearKeyringEnv,
  configureKeyringEnv,
  generateTestKeyPair,
} from './_workflow-test-keys.js';

const originalEnv = { ...process.env };
const HUMAN_ID = '10000000-0000-4000-8000-000000000011';
const AGENT_ID = '20000000-0000-4000-8000-000000000022';
const PROXY_ID = '30000000-0000-4000-8000-000000000033';

const SAMPLE_BODY = {
  domainId: '40000000-0000-4000-8000-000000000001',
  workflowInstanceId: '40000000-0000-4000-8000-000000000002',
  nodeVisitId: '40000000-0000-4000-8000-000000000003',
  assistanceCaseId: '40000000-0000-4000-8000-000000000004',
  questionId: '40000000-0000-4000-8000-000000000005',
  sourceRevision: 1,
  requestId: '40000000-0000-4000-8000-000000000006',
  answerDigest: 'a'.repeat(64),
  sourceMessageId: 'personal-wb-msg-001',
  channel: 'personal_workbench',
};

beforeEach(() => {
  const key = generateTestKeyPair('v1-decision-confirm-test-key');
  configureKeyringEnv({ activeKid: key.kid, activePrivateKeyPem: key.privateKeyPem });
  resetWorkflowKeyringForTests();
  initializeV1TokenIssuer();
});

afterEach(() => {
  clearKeyringEnv();
  resetWorkflowKeyringForTests();
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  Object.assign(process.env, originalEnv);
});

async function withServer(
  isHumanActive: (userId: string) => Promise<boolean>,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use('/oauth', createDecisionConfirmationRouter({ isHumanActive }));
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof OAuthHttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'internal_error' });
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('human V1 access token mints workflow_decision_human token and RS256 decision_confirmation proof', () => {
  const humanAccess = signV1HumanAccessToken({
    userId: HUMAN_ID,
    clientId: 'personal-workbench-client',
    audience: 'agent-core-website-human-v1',
  });
  const verifiedHuman = verifyAnyRegisteredV1HumanAccessToken(humanAccess.token);
  assert.equal(verifiedHuman.sub, HUMAN_ID);
  assert.equal(verifiedHuman.principal_type, 'user');

  const decisionTok = signV1WorkflowDecisionHumanToken({
    humanPrincipalId: verifiedHuman.sub,
    clientId: verifiedHuman.client_id,
    actingPrincipalId: PROXY_ID,
  });
  const decoded = jwt.decode(decisionTok.access_token) as Record<string, unknown>;
  assert.equal(decoded.aud, WORKFLOW_DECISION_AUDIENCE);
  assert.equal(decoded.principal_type, 'human');
  assert.equal(decoded.token_use, WORKFLOW_DECISION_HUMAN_TOKEN_USE);
  assert.equal(decoded.scope, WORKFLOW_DECISION_SCOPES);
  assert.deepEqual(decoded.act, { sub: PROXY_ID });
  assert.equal(typeof decoded.iat, 'number');
  assert.equal(decoded.iat, decoded.nbf);

  const minted = signV1DecisionConfirmationProof({
    humanPrincipalId: HUMAN_ID,
    ...SAMPLE_BODY,
    actingPrincipalId: PROXY_ID,
  });
  assert.ok(minted.verifier_authority_ref.startsWith('v1.jws.'));
  const verifiedProof = verifyV1DecisionConfirmationProof(minted.verifier_authority_ref);
  assert.equal(typeof verifiedProof.iat, 'number');
  assert.equal(verifiedProof.iat, verifiedProof.nbf);
  assert.equal(verifiedProof.sub, HUMAN_ID);
  assert.equal(verifiedProof.token_use, DECISION_CONFIRMATION_TOKEN_USE);
  assert.equal(verifiedProof.question_id, SAMPLE_BODY.questionId);
  assert.equal(verifiedProof.source_revision, 1);
  assert.equal(verifiedProof.answer_digest, SAMPLE_BODY.answerDigest);
});

test('machine agent access token is rejected by verifyAnyRegisteredV1HumanAccessToken', () => {
  const machine = signV1DirectMachineToken({
    principalId: AGENT_ID,
    principalType: 'agent',
    agentId: 'owner-agent',
    clientId: 'machine-client',
    audience: 'svc-workflow',
    scope: 'workflow.execute workflow.read',
  });
  assert.throws(() => verifyAnyRegisteredV1HumanAccessToken(machine.token));
});

test('HTTP routes enforce human auth, active-user check, closed schema, and reject agent tokens', async () => {
  const humanAccess = signV1HumanAccessToken({
    userId: HUMAN_ID,
    clientId: 'personal-workbench-client',
    audience: 'agent-core-website-human-v1',
  });
  const machineAccess = signV1DirectMachineToken({
    principalId: AGENT_ID,
    principalType: 'agent',
    agentId: 'owner-agent',
    clientId: 'machine-client',
    audience: 'svc-workflow',
    scope: 'workflow.execute workflow.read',
  });

  await withServer(async (uid) => uid === HUMAN_ID, async (baseUrl) => {
    // 1. Valid human mints decision token
    const tokRes = await fetch(`${baseUrl}/oauth/decision-tokens`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${humanAccess.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ actingPrincipalId: PROXY_ID }),
    });
    assert.equal(tokRes.status, 200);
    const tokBody = await tokRes.json() as Record<string, unknown>;
    assert.equal(tokBody.sub, HUMAN_ID);
    assert.equal(tokBody.scope, WORKFLOW_DECISION_SCOPES);

    // 2. Valid human mints signed confirmation proof
    const confRes = await fetch(`${baseUrl}/oauth/decision-confirmations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${humanAccess.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(SAMPLE_BODY),
    });
    assert.equal(confRes.status, 200);
    const confBody = await confRes.json() as { verifier_authority_ref: string; sub: string };
    assert.equal(confBody.sub, HUMAN_ID);
    const verified = verifyV1DecisionConfirmationProof(confBody.verifier_authority_ref);
    assert.equal(verified.answer_digest, SAMPLE_BODY.answerDigest);

    // 3. Machine agent token cannot forge human decision token or confirmation proof
    const agentRes = await fetch(`${baseUrl}/oauth/decision-confirmations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${machineAccess.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(SAMPLE_BODY),
    });
    assert.equal(agentRes.status, 401);

    // 4. Unknown extra field fails closed with 400
    const badRes = await fetch(`${baseUrl}/oauth/decision-confirmations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${humanAccess.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...SAMPLE_BODY, extraField: true }),
    });
    assert.equal(badRes.status, 400);
  });

  // 5. Disabled human principal immediately rejected with 403
  await withServer(async () => false, async (baseUrl) => {
    const disabledRes = await fetch(`${baseUrl}/oauth/decision-confirmations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${humanAccess.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(SAMPLE_BODY),
    });
    assert.equal(disabledRes.status, 403);
  });
});
