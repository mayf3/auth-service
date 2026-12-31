import { constants, randomBytes, randomUUID, X509Certificate } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { constants as headers } from 'node:http2';
import { createServer } from 'node:https';
import { TLSSocket } from 'node:tls';
import { Prisma } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { getWorkflowKeyring } from '../lib/oauth/workflow-keyring.js';
import { getV1AudienceDefinitions, getV1ContractSettings, getV1RuntimeSnapshot } from '../lib/oauth/v1/contract.js';
import { assertHumanAudienceGrant } from '../lib/oauth/v1/human-support.js';
import { initializeV1TokenIssuer } from '../lib/oauth/v1/signer.js';
import {
  hash, pairing, readRequest, requireFact, submitRequest, verifyEvidence, WorkItemError,
  type Input, type Pair, type Query, type WorkItemEvidence,
} from '../lib/oauth/v1/work-item-evidence.js';
import { beginLogin, exchangeLogin, lockDedicatedSource, pinOwner, type OwnerProvider, type PinnedOwner } from '../lib/oauth/v1/work-item-flow.js';
import { assertPairSnapshot, dedicated, dedicatedPolicy, type ClientPolicy } from '../lib/oauth/v1/work-item-client.js';
import { installPair, pairId } from '../lib/oauth/v1/work-item-login.js';

type Source = { sub: string; stateHash: string; expiry: number };
type Reply = { work_item_attestation: string; expires_in: number; work_item_confirmation?: string };
const now = () => Math.floor(Date.now() / 1000);

async function lockSource(tx: Prisma.TransactionClient, p: Pair, q: Query) {
  // Hold every local revocation root through the append-only issuance commit.
  const source = await tx.$queryRaw<Source[]> `
    SELECT u.id::text AS sub, encode(sha256(convert_to(t.state, 'UTF8')), 'hex') AS "stateHash",
      LEAST((a.details->>'hwi_exp')::int8, floor(extract(epoch FROM s.absolute_expires_at))::int8,
        floor(extract(epoch FROM f.absolute_expires_at))::int8)::float8 AS expiry
    FROM auth_security_audits a
    JOIN users u ON u.id=a.user_id
    JOIN human_clients c ON c.id=a.human_client_id
    JOIN human_sessions s ON s.id=a.human_session_id AND s.human_client_id=c.id AND s.user_id=u.id
    JOIN refresh_families f ON f.id=s.token_family_id AND f.human_session_id=s.id AND f.id=a.refresh_family_id
    JOIN authorization_transactions t ON t.id=${q.loginRef}::uuid
      AND t.authenticated_user_id=u.id AND t.human_client_id=c.id
    JOIN human_audience_grants g ON g.human_client_id=c.id AND g.audience_id=t.audience_id
    JOIN auth_audiences r ON r.audience_id=g.audience_id
    WHERE a.event_type='session.created' AND a.result='success'
      AND a.details->>'hwi_login'=${q.loginRef} AND a.details->>'hwi_pair'=${pairId(p)}
      AND a.details->>'hwi_exp' IS NOT NULL AND a.details->>'hwi_client'=c.version::text
      AND a.details->>'hwi_grant'=g.version::text
      AND (a.details->>'hwi_source')::timestamptz AT TIME ZONE 'UTC'=g.created_at
      AND u.id=${q.sub}::uuid AND u.status='active' AND c.client_id=${p.clientId}
      AND c.status='active' AND c.revoked_at IS NULL AND c.client_type='confidential_web'
      AND c.client_authentication_method='client_secret_basic' AND c.credential_verifier IS NOT NULL
      AND t.status='consumed' AND t.code_challenge_method='S256' AND t.audience_id=${p.loginAudience}
      AND s.status='active' AND s.revoked_at IS NULL AND f.status='active' AND f.revoked_at IS NULL
      AND r.status='active' AND r.human_access_enabled
    FOR SHARE OF u,c,s,f,t,g,r`;
  requireFact(source.length === 1 && source[0].expiry > now());
  const grant = await tx.humanAudienceGrant.findFirst({
    where: { humanClient: { clientId: p.clientId }, audienceId: p.loginAudience },
    include: { audience: true },
  });
  assertHumanAudienceGrant(p.loginAudience, grant ?? undefined);
  return source[0];
}

async function checkIndexes(tx: Prisma.TransactionClient) {
  const indexes = await tx.$queryRaw<{ ready: boolean }[]> `
    SELECT count(*)=3 AS ready FROM pg_index
    WHERE indrelid='auth_security_audits'::regclass AND indisunique AND indisvalid AND indisready
      AND indexrelid IN (to_regclass('hwi_key_unique'), to_regclass('hwi_challenge_unique'),
                         to_regclass('hwi_confirmation_unique'))`;
  requireFact(indexes[0]?.ready, 503);
}

function sign(claims: object) {
  const { active } = getWorkflowKeyring();
  return jwt.sign(claims, active.privateKey, { algorithm: 'RS256', keyid: active.kid });
}

// Invoked only by the dedicated TLS handler. No token or response leaves the
// callback until both the grant holder and the local audit transaction finish.
async function issueWorkItem(p: Pair, readers: WorkItemEvidence, input: Input, assertChannel: () => number, owner?: PinnedOwner) {
  assertChannel();
  const submit = 'idempotencyKey' in input;
  requireFact(input.body.domainId === p.domainId && (!submit || p.submit));
  const links = await prisma.authSecurityAudit.findMany({
    where: { eventType: 'session.created', result: 'success',
      details: { path: ['hwi_login'], equals: input.loginRef } },
    take: 2, select: { userId: true },
  });
  requireFact(links.length === 1 && links[0].userId, 401);
  const q: Query = Object.freeze({
    challenge: randomBytes(32).toString('hex'), sub: links[0].userId, clientId: p.clientId,
    domainId: p.domainId, loginRef: input.loginRef, purpose: submit ? 'submit' : 'read',
    ...(submit ? { activationId: input.body.activationId, transitionId: input.body.transitionId } : {}),
  });
  const audiences = getV1AudienceDefinitions().filter(a => a.scopeNamespace === 'workflow');
  requireFact(audiences.length === 1 && !audiences[0].humanAccessEnabled && audiences[0].status === 'active', 503);
  let active = true;
  let called = false;
  let reply: Reply | undefined;
  let expires = 0;
  try {
    await readers.withGrant(q, async provided => {
      requireFact(active && !called, 503);
      called = true;
      const grant = structuredClone(provided);
      reply = await prisma.$transaction(async tx => {
        await checkIndexes(tx);
        const source = dedicated(p) ? await lockDedicatedSource(tx, p, q, owner) : await lockSource(tx, p, q);
        if (owner && submit) {
          const option = grant.option;
          requireFact(option && Object.entries(owner.item).every(([k,v]) => option[k as keyof typeof owner.item] === v));
        }
        const proof = await verifyEvidence(readers, input, q, grant, source.stateHash);
        const ownerUntil = owner ? await owner.check(q.loginRef, source.stateHash, q.purpose) : Infinity;
        if (dedicated(p)) assertPairSnapshot();
        const iat = now();
        const exp = Math.min(iat + 60, ownerUntil, proof.until, source.expiry, p.expiresAt, assertChannel());
        requireFact(active && exp > iat);
        const common = {
          iss: getV1ContractSettings().exactIssuer, aud: audiences[0].audienceId, sub: q.sub,
          client_id: p.clientId, principal_type: 'human', version: 'hwi/1', domain_id: p.domainId,
          grant_epoch: proof.epoch, iat, nbf: iat, exp,
        };
        const attestation = randomUUID();
        const confirmation = randomUUID();
        const result: Reply = {
          work_item_attestation: sign({ ...common, type: 'work_item_attestation',
            token_use: 'workflow_work_item_human', jti: attestation,
            scope: submit ? 'workflow.work_item.read workflow.work_item.submit' : 'workflow.work_item.read' }),
          expires_in: exp - iat,
        };
        if (proof.confirmation) {
          result.work_item_confirmation = sign({ ...common, jti: confirmation,
            type: 'work_item_confirmation', token_use: 'work_item_confirmation', ...proof.confirmation });
        }
        await tx.authSecurityAudit.create({ data: {
          eventType: submit ? 'hwi.confirm' : 'hwi.read', result: 'success', userId: q.sub,
          details: { issuer: common.iss, attestation, pair: pairId(p), domain: p.domainId,
            client: p.clientId, epoch: proof.epoch, iat, exp,
            ...(proof.confirmation ? {
              confirmation, activation: proof.confirmation.activation_id,
              action: proof.confirmation.action_digest, key_hash: hash(proof.confirmation.idempotency_key),
              challenge_hash: proof.challengeHash,
            } : {}),
          },
        } });
        assertChannel();
        requireFact(active && exp > now(), 503);
        expires = exp;
        return result;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new WorkItemError(409);
    throw error;
  } finally {
    active = false;
  }
  assertChannel();
  if (dedicated(p)) assertPairSnapshot();
  requireFact(reply, called ? 503 : 403);
  requireFact(expires > now(), 503);
  return reply;
}

const readPath = '/work-item/attestations';
const submitPath = '/work-item/confirmations';

// Parse only a single, flat, UTF-8 object. JSON.parse alone would silently
// discard earlier values of duplicate members, including escaped spellings.
function parseBody(text: string) {
  const member = /\s*([,{])\s*"([a-zA-Z_]+)"\s*:\s*(?:null|[1-9][0-9]*|"(?:[^"\\]|\\.)*")/y;
  const keys = new Set<string>();
  let end = 0;
  while (true) {
    const next = member.exec(text);
    if (!next) break;
    requireFact(next[1] === (keys.size === 0 ? '{' : ',') && !keys.has(next[2]), 400);
    keys.add(next[2]);
    end = member.lastIndex;
  }
  requireFact(keys.size > 0 && /^\s*}\s*$/.test(text.slice(end)), 400);
  return JSON.parse(text);
}

async function parseRequest(req: IncomingMessage, p: Pair, channel: () => number, owner?: PinnedOwner) {
  const begin = dedicated(p) && req.url === '/work-item/login/begin';
  const exchange = dedicated(p) && req.url === (owner ? '/work-item/login/owner' : '/work-item/login/exchange');
  const submit = req.url === submitPath;
  requireFact(req.method === 'POST' && (begin || exchange || submit || req.url === readPath), 400);
  const allowed = new Set([headers.HTTP2_HEADER_HOST, headers.HTTP2_HEADER_ACCEPT, headers.HTTP2_HEADER_USER_AGENT,
    headers.HTTP2_HEADER_CONNECTION, headers.HTTP2_HEADER_ACCEPT_ENCODING,
    'x-hwi-login-ref', 'content-type', 'content-length']);
  if (submit) allowed.add('idempotency-key');
  if (begin || exchange) allowed.delete('x-hwi-login-ref');
  if (exchange) allowed.add('authorization');
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    requireFact(allowed.delete(req.rawHeaders[i].toLowerCase()), 400);
  }
  const length = Number(req.headers['content-length']);
  requireFact(req.headers.host && /^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? '')
    && Number.isInteger(length) && length > 0 && length <= 8192, 400);
  const buffers: Buffer[] = [];
  for await (const chunk of req) buffers.push(chunk);
  let body: unknown;
  try {
    body = parseBody(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(buffers)));
  } catch {
    throw new WorkItemError(400);
  }
  if (dedicated(p)) {
    if (begin) return beginLogin(p, body, channel, owner);
    if (exchange) return exchangeLogin(p, body, req.headers.authorization, channel, owner);
  }
  try {
    const loginRef = req.headers['x-hwi-login-ref'];
    return submit ? submitRequest.parse({ loginRef, body, idempotencyKey: req.headers['idempotency-key'] })
      : readRequest.parse({ loginRef, body });
  } catch {
    throw new WorkItemError(400);
  }
}

type Transport = { key: string | Buffer; cert: string | Buffer; ca: string | Buffer };

// No production listener or shared router. An authorized installer owns
// listen/close and the read-only adapters in the same process as PKCE login.
export function createWorkItemServer(options: Pair & { tls: Transport; evidence: WorkItemEvidence }) {
  const { tls, evidence, ...policy } = options;
  return buildServer(Object.freeze(pairing.parse(policy)), tls, evidence);
}

export function createPairedWorkItemServer(options: ClientPolicy & {
  tls: Transport; evidence: WorkItemEvidence; owner?: OwnerProvider;
}) {
  const { tls, evidence, owner, ...policy } = options;
  const p = dedicatedPolicy(policy);
  // An incomplete owner configuration must never silently enable browser login.
  if ('owner' in options) {
    requireFact(owner && Object.hasOwn(options, 'owner'), 503);
    return buildServer(p, tls, evidence, pinOwner(p, owner));
  }
  return buildServer(p, tls, evidence);
}

function buildServer(pair: Pair, tls: Transport, evidence: WorkItemEvidence, owner?: PinnedOwner) {
  requireFact(env.AUTH_CONTRACT_MODE === 'v1' && pair.expiresAt > now(), 503);
  requireFact(evidence && typeof evidence.withGrant === 'function' && typeof evidence.login === 'function'
    && (!pair.submit || (typeof evidence.interaction === 'function' && typeof evidence.material === 'function')), 503);
  initializeV1TokenIssuer();
  // The reviewed snapshot verifies its manifest and complete audience table.
  if (!dedicated(pair)) {
    requireFact(getV1RuntimeSnapshot().contractVersion === '1.18.0', 503);
    requireFact(getV1AudienceDefinitions().some(a => a.audienceId === pair.loginAudience
    && a.humanAccessEnabled && a.status === 'active' && a.acceptedPrincipalTypes.includes('user')), 503);
  }
  // Pin adapter functions at installation, before processing any requests.
  const readers = Object.freeze({
    withGrant: evidence.withGrant.bind(evidence), login: evidence.login.bind(evidence),
    interaction: evidence.interaction?.bind(evidence), material: evidence.material?.bind(evidence),
  });
  const leaf = new X509Certificate(tls.cert);
  const authority = new X509Certificate(tls.ca);
  const valid = (c: X509Certificate) => Date.parse(c.validFrom) <= Date.now() && Date.now() < Date.parse(c.validTo);
  requireFact(valid(leaf) && !leaf.ca && authority.ca && valid(authority), 503);

  let installed = false;
  const server = createServer({
    key: tls.key, cert: tls.cert, ca: tls.ca, requestCert: true, rejectUnauthorized: true,
    minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3', secureOptions: constants.SSL_OP_NO_TICKET,
    maxHeaderSize: 8192, requestTimeout: 10000, headersTimeout: 5000,
  }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Connection', 'close');
    res.setHeader('Content-Type', 'application/json');
    const assertChannel = () => {
      const socket = req.socket;
      requireFact(installed && server.listening && !socket.destroyed && socket instanceof TLSSocket
        && socket.authorized && socket.getProtocol() === 'TLSv1.3' && !socket.isSessionReused(), 401);
      const peer = socket.getPeerX509Certificate();
      requireFact(peer && !peer.ca && valid(peer) && valid(leaf) && valid(authority)
        && hash(peer.raw) === pair.clientCertSha256 && now() < pair.expiresAt, 401);
      return Math.floor(Math.min(...[peer, leaf, authority].map(c => Date.parse(c.validTo))) / 1000);
    };
    try {
      assertChannel();
      const input = await parseRequest(req, pair, assertChannel, owner);
      const result = 'body' in input ? await issueWorkItem(pair, readers, input, assertChannel, owner) : input;
      assertChannel();
      res.end(JSON.stringify(result));
    } catch (error) {
      res.statusCode = error instanceof WorkItemError ? error.status : 503;
      res.end('{"error":"work_item_not_issued"}');
    }
  });
  server.once('listening', () => {
    let release: () => void;
    try { release = installPair(pair); } catch { server.close(); return; }
    installed = true;
    server.once('close', () => { installed = false; release(); });
  });
  return server;
}
