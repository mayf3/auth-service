import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { getWorkflowKeyring } from '../workflow-keyring.js';
import { getV1AudienceDefinitions, getV1ContractSettings } from './contract.js';
import { verifyV1HumanAccessToken, type V1HumanAccessTokenClaims } from './signer.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

export const WORKFLOW_DECISION_HUMAN_TOKEN_USE = 'workflow_decision_human';
export const DECISION_CONFIRMATION_TOKEN_USE = 'decision_confirmation';
export const WORKFLOW_DECISION_SCOPES = 'workflow.decision.answer workflow.decision.read';
export const WORKFLOW_DECISION_AUDIENCE = 'svc-workflow';
export const WORKFLOW_DECISION_HUMAN_TTL_SECONDS = 300;
export const DECISION_CONFIRMATION_TTL_SECONDS = 120;

export interface SignWorkflowDecisionHumanTokenParams {
  humanPrincipalId: string;
  clientId: string;
  actingPrincipalId?: string;
  sourceExp?: number;
  now?: number;
}

export interface WorkflowDecisionHumanClaims {
  iss: string;
  sub: string;
  aud: string;
  principal_type: 'human';
  client_id: string;
  token_use: typeof WORKFLOW_DECISION_HUMAN_TOKEN_USE;
  type: 'access';
  version: string;
  scope: string;
  act?: { sub: string };
  jti: string;
  iat: number;
  nbf: number;
  exp: number;
}

export interface SignDecisionConfirmationParams {
  humanPrincipalId: string;
  domainId: string;
  workflowInstanceId: string;
  nodeVisitId: string;
  assistanceCaseId: string;
  questionId: string;
  sourceRevision: number;
  requestId: string;
  answerDigest: string;
  sourceMessageId: string;
  channel: string;
  actingPrincipalId?: string;
  sourceExp?: number;
  now?: number;
}

export interface DecisionConfirmationClaims {
  iss: string;
  sub: string;
  aud: string;
  principal_type: 'human';
  token_use: typeof DECISION_CONFIRMATION_TOKEN_USE;
  type: 'decision_confirmation';
  version: string;
  jti: string;
  domain_id: string;
  workflow_instance_id: string;
  node_visit_id: string;
  assistance_case_id: string;
  question_id: string;
  source_revision: number;
  request_id: string;
  answer_digest: string;
  source_message_id: string;
  channel: string;
  act?: { sub: string };
  iat: number;
  nbf: number;
  exp: number;
}

function assertUuid(value: string, field: string): void {
  if (!UUID_PATTERN.test(value)) {
    throw new Error(`Invalid UUID for ${field}.`);
  }
}

function peekHeader(token: string): Record<string, unknown> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Compact JWT must have three segments.');
  const decoded = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
    throw new Error('JWT header must be a JSON object.');
  }
  return decoded as Record<string, unknown>;
}

/**
 * Verify a V1 Human Access Token against any registered human-enabled audience
 * (e.g. `agent-core-website-human-v1` or `svc-okr`). Rejects agent/service tokens.
 */
export function verifyAnyRegisteredV1HumanAccessToken(
  token: string,
  now = Math.floor(Date.now() / 1000),
): V1HumanAccessTokenClaims {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed bearer token.');
  }
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new Error('Malformed bearer token payload.');
  }
  const aud = typeof payload.aud === 'string' ? payload.aud : '';
  const humanAudiences = getV1AudienceDefinitions()
    .filter((a) => a.humanAccessEnabled && a.acceptedPrincipalTypes.includes('user'))
    .map((a) => a.audienceId);
  if (!aud || !humanAudiences.includes(aud)) {
    throw new Error('Bearer token audience is not a registered V1 human audience.');
  }
  return verifyV1HumanAccessToken(token, aud, now);
}

/**
 * Mint a narrowly scoped `workflow_decision_human` access token for `svc-workflow`
 * `/decision-questions*` and `/answers*` routes. Structurally disjoint from agent
 * `access` and `workflow_obo` tokens so it can never invoke agent/owner endpoints.
 */
export function signV1WorkflowDecisionHumanToken(
  params: SignWorkflowDecisionHumanTokenParams,
): { access_token: string; token_type: 'Bearer'; expires_in: number; scope: string; sub: string; jti: string } {
  assertUuid(params.humanPrincipalId, 'humanPrincipalId');
  if (!params.clientId) throw new Error('clientId is required.');
  if (params.actingPrincipalId !== undefined) {
    assertUuid(params.actingPrincipalId, 'actingPrincipalId');
  }
  const settings = getV1ContractSettings();
  const { active } = getWorkflowKeyring();
  const now = params.now ?? Math.floor(Date.now() / 1000);
  const rawExp = now + WORKFLOW_DECISION_HUMAN_TTL_SECONDS;
  const exp = params.sourceExp !== undefined ? Math.min(rawExp, params.sourceExp) : rawExp;
  if (exp <= now) {
    throw new Error('Source human token has already expired.');
  }
  const jti = `wdh-${randomUUID()}`;
  const claims: WorkflowDecisionHumanClaims = {
    iss: settings.exactIssuer,
    sub: params.humanPrincipalId.toLowerCase(),
    aud: WORKFLOW_DECISION_AUDIENCE,
    principal_type: 'human',
    client_id: params.clientId,
    token_use: WORKFLOW_DECISION_HUMAN_TOKEN_USE,
    type: 'access',
    version: settings.tokenVersion,
    scope: WORKFLOW_DECISION_SCOPES,
    ...(params.actingPrincipalId ? { act: { sub: params.actingPrincipalId.toLowerCase() } } : {}),
    jti,
    iat: now,
    nbf: now,
    exp,
  };
  const privateKey = active.privateKey.export({ format: 'pem', type: 'pkcs8' });
  const token = jwt.sign(claims, privateKey, {
    algorithm: 'RS256',
    keyid: active.kid,
    noTimestamp: true,
  });
  return {
    access_token: token,
    token_type: 'Bearer',
    expires_in: exp - now,
    scope: WORKFLOW_DECISION_SCOPES,
    sub: claims.sub,
    jti,
  };
}

/**
 * Mint a short-lived RS256-signed Decision Confirmation Proof (`CTR-ADH-003`)
 * cryptographically binding `(Q, sourceRevision, humanPrincipalId, answerDigest,
 * requestId, sourceMessageId, channel)`.
 */
export function signV1DecisionConfirmationProof(
  params: SignDecisionConfirmationParams,
): {
  verifier_authority_ref: string;
  confirmation_proof: string;
  jti: string;
  expires_in: number;
  sub: string;
} {
  assertUuid(params.humanPrincipalId, 'humanPrincipalId');
  assertUuid(params.domainId, 'domainId');
  assertUuid(params.workflowInstanceId, 'workflowInstanceId');
  assertUuid(params.nodeVisitId, 'nodeVisitId');
  assertUuid(params.assistanceCaseId, 'assistanceCaseId');
  assertUuid(params.questionId, 'questionId');
  assertUuid(params.requestId, 'requestId');
  if (!Number.isInteger(params.sourceRevision) || params.sourceRevision < 1) {
    throw new Error('sourceRevision must be a positive integer.');
  }
  if (!SHA256_HEX_PATTERN.test(params.answerDigest)) {
    throw new Error('answerDigest must be 64-character lowercase hex SHA-256.');
  }
  if (!params.sourceMessageId || params.sourceMessageId.length > 256) {
    throw new Error('sourceMessageId must be a non-empty string up to 256 chars.');
  }
  if (!params.channel || params.channel.length > 64) {
    throw new Error('channel must be a non-empty string up to 64 chars.');
  }
  if (params.actingPrincipalId !== undefined) {
    assertUuid(params.actingPrincipalId, 'actingPrincipalId');
  }

  const settings = getV1ContractSettings();
  const { active } = getWorkflowKeyring();
  const now = params.now ?? Math.floor(Date.now() / 1000);
  const rawExp = now + DECISION_CONFIRMATION_TTL_SECONDS;
  const exp = params.sourceExp !== undefined ? Math.min(rawExp, params.sourceExp) : rawExp;
  if (exp <= now) {
    throw new Error('Source human token has already expired.');
  }
  const jti = `dcf-${randomUUID()}`;
  const claims: DecisionConfirmationClaims = {
    iss: settings.exactIssuer,
    sub: params.humanPrincipalId.toLowerCase(),
    aud: WORKFLOW_DECISION_AUDIENCE,
    principal_type: 'human',
    token_use: DECISION_CONFIRMATION_TOKEN_USE,
    type: 'decision_confirmation',
    version: settings.tokenVersion,
    jti,
    domain_id: params.domainId.toLowerCase(),
    workflow_instance_id: params.workflowInstanceId.toLowerCase(),
    node_visit_id: params.nodeVisitId.toLowerCase(),
    assistance_case_id: params.assistanceCaseId.toLowerCase(),
    question_id: params.questionId.toLowerCase(),
    source_revision: params.sourceRevision,
    request_id: params.requestId.toLowerCase(),
    answer_digest: params.answerDigest,
    source_message_id: params.sourceMessageId,
    channel: params.channel,
    ...(params.actingPrincipalId ? { act: { sub: params.actingPrincipalId.toLowerCase() } } : {}),
    iat: now,
    nbf: now,
    exp,
  };
  const privateKey = active.privateKey.export({ format: 'pem', type: 'pkcs8' });
  const proofJwt = jwt.sign(claims, privateKey, {
    algorithm: 'RS256',
    keyid: active.kid,
    noTimestamp: true,
  });
  return {
    verifier_authority_ref: `v1.jws.${proofJwt}`,
    confirmation_proof: proofJwt,
    jti,
    expires_in: exp - now,
    sub: claims.sub,
  };
}

export function verifyV1DecisionConfirmationProof(
  proofOrRef: string,
  now = Math.floor(Date.now() / 1000),
): DecisionConfirmationClaims {
  const token = proofOrRef.startsWith('v1.jws.') ? proofOrRef.slice('v1.jws.'.length) : proofOrRef;
  const settings = getV1ContractSettings();
  const header = peekHeader(token);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new Error('Decision confirmation proof requires alg=RS256 and kid.');
  }
  const key = getWorkflowKeyring().verificationKeys.get(header.kid);
  if (!key) throw new Error('Decision confirmation proof kid is not recognized.');
  const publicKey = key.publicKey.export({ format: 'pem', type: 'spki' });
  const claims = jwt.verify(token, publicKey, {
    algorithms: ['RS256'],
    issuer: settings.exactIssuer,
    audience: WORKFLOW_DECISION_AUDIENCE,
    clockTimestamp: now,
    clockTolerance: settings.clockSkewToleranceSeconds,
  }) as unknown as DecisionConfirmationClaims;
  if (claims.token_use !== DECISION_CONFIRMATION_TOKEN_USE
    || claims.type !== 'decision_confirmation'
    || claims.principal_type !== 'human'
    || claims.version !== settings.tokenVersion
    || !UUID_PATTERN.test(claims.sub)
    || !SHA256_HEX_PATTERN.test(claims.answer_digest)
    || !Number.isInteger(claims.source_revision)
    || claims.source_revision < 1) {
    throw new Error('Decision confirmation proof has invalid claims.');
  }
  return claims;
}
