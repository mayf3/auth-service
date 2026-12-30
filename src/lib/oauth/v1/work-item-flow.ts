import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../prisma.js';
import { authenticateHumanClient, writeHumanSecurityAudit } from './human-support.js';
import { issueAuthorizationCodeCredential, parseAuthorizationCode, pkceS256, verifyOpaqueSecret } from './credentials.js';
import { getV1ContractSettings } from './contract.js';
import { checkClient, type Dedicated } from './work-item-client.js';
import { pairId } from './work-item-login.js';
import { V1OAuthError } from './errors.js';
import { WorkItemError, requireFact, type Query } from './work-item-evidence.js';

const transaction = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };
const state = z.string().regex(/^[A-Za-z0-9_-]{32,512}$/);
const start = z.object({ state, codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();
const exchange = z.object({
  authorizationTransactionId: z.string().uuid(), state,
  code: z.string().regex(/^hwi1\.[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/),
  codeVerifier: z.string().regex(/^[A-Za-z0-9_.~-]{43,128}$/),
}).strict();

export function beginLogin(p: Dedicated, body: unknown, channel: () => number) {
  const input = start.safeParse(body);
  requireFact(input.success, 400);
  return prisma.$transaction(async tx => {
    const client = await checkClient(tx, p);
    const createdAt = new Date();
    const seconds = Math.min(p.expiresAt, channel()) - Math.ceil(createdAt.getTime() / 1000);
    const ttl = Math.min(getV1ContractSettings().authorizationTransactionTtlSeconds, seconds);
    requireFact(ttl > 0);
    const login = await tx.authorizationTransaction.create({ data: {
      humanClientId: client.id, audienceId: p.loginAudience, redirectUri: p.redirectUri,
      ...input.data, createdAt, expiresAt: new Date(createdAt.getTime() + ttl * 1000),
    } });
    return { authorization_transaction_id: login.id, expires_in: ttl };
  }, transaction);
}

async function readLogin(tx: Prisma.TransactionClient, p: Dedicated, loginRef: string) {
  const client = await checkClient(tx, p);
  await tx.$queryRaw`SELECT id FROM authorization_transactions WHERE id=${loginRef}::uuid FOR UPDATE`;
  const login = await tx.authorizationTransaction.findUnique({ where: { id: loginRef } });
  requireFact(login && login.humanClientId === client.id && login.audienceId === p.loginAudience
    && login.redirectUri === p.redirectUri && login.codeChallengeMethod === 'S256'
    && !login.consumedAt && login.expiresAt > new Date(), 409);
  return { client, login };
}

export function validateLogin(p: Dedicated, loginRef: string) {
  return prisma.$transaction(async tx => {
    const { login } = await readLogin(tx, p, loginRef);
    requireFact(login.status === 'pending' && !login.authenticatedUserId, 409);
  }, transaction);
}

// No password is sent through the service client. Authentication stays on
// the registered HTTPS origin, under the native user and password rules.
export async function authenticateLogin(p: Dedicated, loginRef: string, email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, status: true, password: true } });
  const accepted = await bcrypt.compare(password, user?.password ?? await bcrypt.hash(randomUUID(), 10));
  requireFact(user?.status === 'active' && accepted, 401);
  return prisma.$transaction(async tx => {
    const { client, login } = await readLogin(tx, p, loginRef);
    const current = await tx.user.findUnique({ where: { id: user.id }, select: { password: true, status: true } });
    requireFact(current?.status === 'active' && current.password === user.password, 401);
    requireFact(login.status === 'pending' && !login.authenticatedUserId, 409);
    const code = issueAuthorizationCodeCredential();
    const issuedAt = new Date();
    const expiresAt = new Date(Math.min(login.expiresAt.getTime(),
      issuedAt.getTime() + getV1ContractSettings().authorizationCodeTtlSeconds * 1000));
    requireFact(expiresAt > issuedAt);
    await tx.authorizationTransaction.update({ where: { id: login.id },
      data: { status: 'authenticated', authenticatedUserId: user.id, version: { increment: 1 } } });
    await tx.authorizationCode.create({ data: {
      id: code.id, credentialVerifier: code.verifier, verifierParametersVersion: code.verifierParametersVersion,
      authorizationTransactionId: login.id, userId: user.id, humanClientId: client.id,
      audienceId: p.loginAudience, redirectUri: p.redirectUri, issuedAt, expiresAt,
    } });
    const url = new URL(p.redirectUri);
    url.searchParams.set('state', login.state);
    url.searchParams.set('code', 'hwi1.' + code.id + '.' + code.secret);
    return url.href;
  }, transaction);
}

export function exchangeLogin(p: Dedicated, body: unknown, header: string | undefined, channel: () => number) {
  const input = exchange.safeParse(body);
  requireFact(input.success, 400);
  const data = input.data;
  const parsed = parseAuthorizationCode(data.code.replace(/^hwi1\./, 'ac1.'));
  const match = header?.match(/^Basic ([A-Za-z0-9+/]+={0,2})$/);
  requireFact(parsed && match, 401);
  const value = Buffer.from(match[1], 'base64').toString('utf8');
  requireFact(Buffer.from(value).toString('base64') === match[1] && value.startsWith(p.clientId + ':'), 401);
  return prisma.$transaction(async tx => {
    const { client, login } = await readLogin(tx, p, data.authorizationTransactionId);
    try {
      authenticateHumanClient(client, p.clientId, { clientId: p.clientId, clientSecret: value.slice(p.clientId.length + 1) });
    } catch (error) {
      if (error instanceof V1OAuthError && error.message === 'invalid_client') throw new WorkItemError(401);
      throw error;
    }
    requireFact(login.status === 'authenticated' && login.authenticatedUserId && login.state === data.state
      && pkceS256(data.codeVerifier) === login.codeChallenge, 401);
    const code = await tx.authorizationCode.findUnique({ where: { id: parsed.id }, include: { user: { select: { status: true } } } });
    requireFact(code && code.authorizationTransactionId === login.id && code.userId === login.authenticatedUserId
      && code.audienceId === p.loginAudience && code.humanClientId === client.id && code.user.status === 'active'
      && code.status === 'active' && code.redirectUri === p.redirectUri && !code.consumedAt
      && verifyOpaqueSecret(parsed.secret, code.credentialVerifier, code.verifierParametersVersion), 401);
    const now = new Date();
    requireFact(code.expiresAt > now && login.expiresAt > now, 409);
    const expiresAt = Math.min(channel(), p.expiresAt,
      Math.floor(now.getTime()/1000) + getV1ContractSettings().humanAccessTtlSeconds);
    const absoluteExpiresAt = new Date(expiresAt * 1000);
    requireFact(absoluteExpiresAt > now);
    const consumed = { status: 'consumed' as const, consumedAt: now, version: { increment: 1 } };
    await tx.authorizationCode.update({ where: { id: code.id }, data: consumed });
    await tx.authorizationTransaction.update({ where: { id: login.id }, data: consumed });
    const session = await tx.humanSession.create({ data: { userId: code.userId, humanClientId: client.id,
      authenticatedAt: now, lastRefreshedAt: now, absoluteExpiresAt } });
    const family = await tx.refreshFamily.create({ data: { humanSessionId: session.id, absoluteExpiresAt } });
    await tx.humanSession.update({ where: { id: session.id }, data: { tokenFamilyId: family.id } });
    await writeHumanSecurityAudit(tx, {
      eventType: 'session.created', result: 'success', requestId: randomUUID(),
      userId: code.userId, humanClientId: client.id, clientId: client.clientId,
      sessionId: session.id, familyId: family.id,
      extraDetails: { hwi_login: login.id, hwi_exp: expiresAt, hwi_client: client.version, hwi_pair: pairId(p) },
    });
    channel();
    return { loginRef: login.id, expiresAt };
  }, transaction);
}

export async function lockDedicatedSource(tx: Prisma.TransactionClient, p: Dedicated, q: Query) {
  const client = await checkClient(tx, p);
  const rows = await tx.$queryRaw<{ expiry: number; stateHash: string }[]>`
    SELECT encode(sha256(convert_to(t.state, 'UTF8')), 'hex') AS "stateHash",
      LEAST((a.details->>'hwi_exp')::int8, floor(extract(epoch FROM s.absolute_expires_at))::int8,
        floor(extract(epoch FROM f.absolute_expires_at))::int8)::float8 AS expiry
    FROM auth_security_audits a
    JOIN users u ON u.id=a.user_id
    JOIN human_sessions s ON s.id=a.human_session_id AND s.human_client_id=a.human_client_id AND s.user_id=u.id
    JOIN refresh_families f ON f.id=s.token_family_id AND f.human_session_id=s.id AND f.id=a.refresh_family_id
    JOIN authorization_transactions t ON t.id=${q.loginRef}::uuid
      AND t.authenticated_user_id=u.id AND t.human_client_id=a.human_client_id
    JOIN authorization_codes c ON c.authorization_transaction_id=t.id AND c.user_id=u.id
    WHERE u.id=${q.sub}::uuid AND u.status='active' AND a.human_client_id=${client.id}::uuid
      AND a.event_type='session.created' AND a.result='success' AND a.details->>'hwi_login'=${q.loginRef}
      AND a.details->>'hwi_pair'=${pairId(p)} AND a.details->>'hwi_exp' IS NOT NULL
      AND a.details->>'hwi_client'=${String(client.version)}
      AND s.status='active' AND s.revoked_at IS NULL AND f.status='active' AND f.revoked_at IS NULL
      AND t.status='consumed' AND t.audience_id=${p.loginAudience} AND t.redirect_uri=${p.redirectUri}
      AND t.code_challenge_method='S256' AND c.status='consumed' AND c.human_client_id=a.human_client_id
      AND c.audience_id=t.audience_id AND c.redirect_uri=t.redirect_uri
      AND NOT EXISTS (SELECT FROM refresh_credentials r WHERE r.session_id=s.id)
    FOR SHARE OF u,s,f,t,c`;
  requireFact(rows.length === 1 && rows[0].expiry > Date.now() / 1000);
  return rows[0];
}
