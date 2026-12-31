import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { env } from '../../../config/env.js';
import { prisma } from '../../prisma.js';
import { getV1AudienceDefinitions, getV1RuntimeSnapshot } from './contract.js';
import { findV1AudienceMismatch } from './grant-migration.js';
import { hash, pairing, requireFact, type Pair } from './work-item-evidence.js';
import { pairId } from './work-item-login.js';

function privateHttps(value: string) {
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
    && !url.host.includes('*') && url.href === value;
}
const policy = pairing.omit({ loginAudience: true }).extend({
  clientId: z.string().regex(/^[A-Za-z0-9._-]{1,96}$/),
  loginOrigin: z.string().refine(v => privateHttps(v + '/') && new URL(v).origin === v),
  redirectUri: z.string().refine(privateHttps),
}).strict();
export type ClientPolicy = z.infer<typeof policy>;
export type Dedicated = Readonly<ClientPolicy & Pair>;
export function dedicated(p: Pair): p is Dedicated { return 'loginOrigin' in p; }

// This compile-time pin is replaced only by the fixed release overlay. No
// runtime version sniffing and no modification to either general verifier.
export function assertPairSnapshot() {
  requireFact(env.AUTH_CONTRACT_MODE === 'v1' && getV1RuntimeSnapshot().contractVersion === '1.18.0', 503);
}
function recipient() {
  assertPairSnapshot();
  const targets = getV1AudienceDefinitions().filter(a => a.scopeNamespace === 'workflow');
  requireFact(targets.length === 1 && targets[0].status === 'active' && !targets[0].humanAccessEnabled
    && !targets[0].acceptedPrincipalTypes.includes('user'), 503);
  return targets[0];
}
export function dedicatedPolicy(input: ClientPolicy): Dedicated {
  const exact = policy.parse(input);
  requireFact(new URL(exact.redirectUri).origin !== exact.loginOrigin);
  return Object.freeze({ ...exact, loginAudience: recipient().audienceId });
}

type Tx = Prisma.TransactionClient;
const registered = 'hwi.client.registered';
const stopped = 'hwi.client.stopped';
// Order a concurrent recipient change against both registration and issuance.
async function checkRecipient(tx: Tx, audienceId: string) {
  await tx.$queryRaw`SELECT audience_id FROM auth_audiences WHERE audience_id=${audienceId} FOR SHARE`;
  const target = await tx.authAudience.findUnique({ where: { audienceId } });
  requireFact(target && !findV1AudienceMismatch(recipient(), target));
}

// A rotation must consume the precise stop of the current registration.
// Follow audit links, never timestamps. A fork, a gap or an orphan fails closed.
async function history(tx: Tx) {
  const rows = await tx.authSecurityAudit.findMany({
    where: { eventType: { in: [registered, stopped] }, result: 'success' },
    select: { eventType: true, humanClientId: true, requestCorrelationId: true, details: true },
  });
  const starts = new Map<string, typeof rows[number]>();
  const ends = new Map<string, typeof rows[number]>();
  const customers = new Set<string>();
  const commands = new Set<string>();
  const verifiers = new Set<string>();
  for (const row of rows) {
    const { humanClientId: client, requestCorrelationId: id } = row;
    requireFact(client && id && !commands.has(id), 503);
    commands.add(id);
    if (row.eventType === registered) {
      const details = row.details as Record<string, unknown>;
      const parent = details?.previousStop === undefined ? '' : details.previousStop;
      requireFact(typeof parent === 'string' && !starts.has(parent) && !customers.has(client)
        && typeof details?.verifier === 'string' && !verifiers.has(details.verifier), 503);
      starts.set(parent, row);
      customers.add(client);
      verifiers.add(details.verifier);
    } else {
      requireFact(!ends.has(client), 503);
      ends.set(client, row);
    }
  }
  let key = '';
  let registration = starts.get(key);
  let stop;
  while (registration) {
    starts.delete(key);
    const client = registration.humanClientId!;
    stop = ends.get(client);
    if (!stop) break;
    ends.delete(client);
    const pair = (registration.details as Record<string, unknown>).pair;
    requireFact(typeof pair === 'string' && (stop.details as Record<string, unknown>)?.pair === pair, 503);
    key = stop.requestCorrelationId!;
    if (!starts.has(key)) break;
    registration = starts.get(key);
  }
  requireFact(!starts.size && !ends.size, 503);
  return { registration, stop, verifiers };
}

// The parent row lock also orders a concurrent FK insert (grant/redirect)
// and the credential or version changes against this transaction.
export async function checkClient(tx: Tx, p: Dedicated) {
  requireFact(p.expiresAt > Date.now() / 1000);
  const { registration, stop } = await history(tx);
  requireFact(!stop);
  const details = registration?.details as Record<string, unknown> | undefined;
  requireFact(details?.pair === pairId(p) && registration?.humanClientId);
  await tx.$queryRaw`SELECT id FROM human_clients WHERE id=${registration.humanClientId}::uuid FOR UPDATE`;
  const client = await tx.humanClient.findUnique({
    where: { id: registration.humanClientId }, include: { redirectUris: true, audienceGrants: true },
  });
  requireFact(client && client.clientId === p.clientId && client.status === 'active' && !client.revokedAt
    && client.version === 1 && client.clientType === 'confidential_web'
    && client.clientAuthenticationMethod === 'client_secret_basic' && client.credentialVerifier
    && hash(client.credentialVerifier) === details.verifier && client.audienceGrants.length === 0
    && client.redirectUris.length === 1 && client.redirectUris[0].redirectUri === p.redirectUri);
  await checkRecipient(tx, p.loginAudience);
  return client;
}

const operation = z.object({
  id: z.string().uuid(), approval: z.string().regex(/^[a-f0-9]{64}$/),
  database: z.string().min(1), operator: z.string().min(1), policy,
}).strict();
const credentialVerifier = z.string().regex(/^[a-f0-9]{32}:[a-f0-9]{128}$/);
const command = z.discriminatedUnion('action', [
  operation.extend({ action: z.literal('register'), credentialVerifier }),
  operation.extend({ action: z.literal('rotate'), credentialVerifier,
    previousStop: z.string().uuid(), previousPolicy: policy }),
  operation.extend({ action: z.literal('stop') }),
]);

// Offline only. The operator supplies a verifier, never the recoverable secret.
// Release of a new secret to its one client is external to this transaction.
export async function administerWorkItemClient(bytes: Buffer, approvedDigest: string) {
  requireFact(hash(bytes) === approvedDigest);
  const cmd = command.parse(JSON.parse(bytes.toString('utf8')));
  const pair = dedicatedPolicy(cmd.policy);
  const descriptor = pairId(pair);
  return prisma.$transaction(async tx => {
    const [caller] = await tx.$queryRaw<{ db: string; actor: string; eligible: boolean }[]>`
      SELECT current_database() AS db, current_user::text AS actor,
        current_user=session_user AND NOT pg_is_in_recovery() AS eligible`;
    requireFact(caller?.eligible && caller.db === cmd.database && caller.actor === cmd.operator);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('hwi.client'))::text`;
    const old = await tx.authSecurityAudit.findMany({ where: { requestCorrelationId: cmd.id }, take: 2 });
    const event = cmd.action === 'stop' ? stopped : registered;
    if (old.length) {
      requireFact(old.length === 1 && old[0].eventType === event
        && (old[0].details as Record<string, unknown>)?.digest === approvedDigest, 409);
      return { event, id: cmd.id, replay: true };
    }
    const { registration, stop, verifiers } = await history(tx);
    let clientId: string;
    if (cmd.action !== 'stop') {
      if (cmd.action === 'register') requireFact(!registration, 409);
      else {
        const prior = dedicatedPolicy(cmd.previousPolicy);
        requireFact(registration?.humanClientId && stop?.requestCorrelationId === cmd.previousStop
          && (registration.details as Record<string, unknown>).pair === pairId(prior)
          && prior.clientId !== pair.clientId && prior.clientCertSha256 !== pair.clientCertSha256
          && prior.redirectUri !== pair.redirectUri && prior.loginOrigin === pair.loginOrigin
          && prior.domainId === pair.domainId && prior.submit === pair.submit
          && prior.expiresAt >= pair.expiresAt && !verifiers.has(hash(cmd.credentialVerifier)), 409);
        const previousId = registration.humanClientId;
        await tx.$queryRaw`SELECT id FROM human_clients WHERE id=${previousId}::uuid FOR UPDATE`;
        const previous = await tx.humanClient.findUnique({ where: { id: previousId },
          include: { redirectUris: true, audienceGrants: true } });
        requireFact(previous && previous.clientId === prior.clientId && previous.version === 2
          && previous.status === 'revoked' && previous.revokedAt && !previous.audienceGrants.length
          && previous.redirectUris.length === 1 && previous.redirectUris[0].redirectUri === prior.redirectUri
          && previous.credentialVerifier && hash(previous.credentialVerifier) ===
            (registration.details as Record<string, unknown>).verifier
          && !await tx.humanSession.findFirst({ where: { humanClientId: previousId, status: 'active' } })
          && !await tx.refreshFamily.findFirst({ where: { humanSession: { humanClientId: previousId },
            status: 'active' } }), 409);
      }
      requireFact(pair.expiresAt > Date.now() / 1000, 409);
      await checkRecipient(tx, pair.loginAudience);
      requireFact(!await tx.humanClientRedirectUri.findFirst({ where: { redirectUri: pair.redirectUri } })
        && !await tx.machineClient.findUnique({ where: { clientId: pair.clientId } }), 409);
      const client = await tx.humanClient.create({ data: {
        clientId: pair.clientId, clientType: 'confidential_web', clientAuthenticationMethod: 'client_secret_basic',
        credentialVerifier: cmd.credentialVerifier, redirectUris: { create: { redirectUri: pair.redirectUri } },
      } });
      clientId = client.id;
    } else {
      requireFact(!stop && registration?.humanClientId
        && (registration.details as Record<string, unknown>)?.pair === descriptor);
      clientId = registration.humanClientId;
      const revokedAt = new Date();
      const change = await tx.humanClient.updateMany({ where: { id: clientId, clientId: pair.clientId,
        status: 'active', version: 1 }, data: { status: 'revoked', revokedAt, version: { increment: 1 } } });
      requireFact(change.count === 1, 409);
      await tx.humanSession.updateMany({ where: { humanClientId: clientId, status: 'active' },
        data: { status: 'revoked', revokedAt, revocationReason: 'client_revoked', version: { increment: 1 } } });
      await tx.refreshFamily.updateMany({ where: { humanSession: { humanClientId: clientId }, status: 'active' },
        data: { status: 'revoked', revokedAt, revokeReason: 'client_revoked', version: { increment: 1 } } });
    }
    if (cmd.action !== 'stop') assertPairSnapshot();
    await tx.authSecurityAudit.create({ data: {
      eventType: event, result: 'success', humanClientId: clientId, requestCorrelationId: cmd.id,
      details: { digest: approvedDigest, approval: cmd.approval, operator: hash(cmd.operator), pair: descriptor,
        ...(cmd.action === 'stop' ? {} : { verifier: hash(cmd.credentialVerifier) }),
        ...(cmd.action === 'rotate' ? { previousStop: cmd.previousStop } : {}) },
    } });
    return { event, id: cmd.id, replay: false };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
