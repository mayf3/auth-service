// Offline only. Never register an HTTP route, load a default datasource or bootstrap
// a production client here. The caller supplies a pinned DB and external approval.
import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { getV1AudienceDefinitions, initializeAuthContract } from './contract.js';
import {
  action, canonical, digest, hash, label, requireTrace, stamp, trace, uuid, verifyFence, type FenceTrust,
} from './trace-fence.js';

type Tx = Prisma.TransactionClient;
const operation = z.object({
  changeId: uuid, tenantId: label, environmentId: label, operation: action,
  clientId: label.nullable(), scopes: z.array(label).max(5), operatorId: label,
  approvalRef: label, reason: label, opensAt: stamp, closesAt: stamp,
}).strict();
export type TraceChange = z.infer<typeof operation>;
export interface Deployment {
  tenantId: string;
  environmentId: string;
  source: string;
  database: string;
  identify(tx: Tx): Promise<string>;
}
const eventType = 'workflow_trace_v1.migration';
const target = { audienceId: trace };
const grantSelection = { machineClientId: true, audienceId: true, version: true, scopes: true };

type Holder = {
  id: string; clientId: string; updatedAt: Date;
  principal: { id: string; principalType: string; agentId: string | null };
};
function traceBinding(client: Holder) {
  return {
    machineClientId: client.id, principalId: client.principal.id,
    principalType: client.principal.principalType, agentId: client.principal.agentId,
    clientRevision: client.updatedAt.toISOString(),
  };
}
async function historyDigest(db: Pick<Tx, 'grantChangeAudit'>, clientId: string) {
  const history = await db.grantChangeAudit.findMany({ where: { clientId }, select: { id: true } });
  return digest(history.map(row => row.id).sort());
}

// An accidental Grant row, client reassignment or restored pre-revocation grant is not
// permission. Only the exact holder and projection at the audited history can issue.
export async function verifyTraceGrantReceipt(
  db: Pick<Tx, 'grantChangeAudit' | 'authSecurityAudit'>, client: Holder,
  current: { scopes: string[]; version: number },
) {
  const result = { machineClientId: client.id, ...target, scopes: current.scopes, version: current.version };
  const binding = digest([client.clientId, traceBinding(client), result, await historyDigest(db, client.clientId)]);
  requireTrace(await db.authSecurityAudit.count({ where: {
    eventType, result: 'success', details: { path: ['binding'], equals: binding },
  } }) === 1);
}

export function registryRow() {
  const definition = getV1AudienceDefinitions().find(row => row.audienceId === trace);
  requireTrace(definition && initializeAuthContract('v1').contractVersion === '1.18.0');
  return { ...definition, acceptedPrincipalTypes: [...definition.acceptedPrincipalTypes],
    registeredScopes: [...definition.registeredScopes], version: 1 };
}

async function registry(tx: Tx) {
  const row = await tx.authAudience.findUnique({ where: target });
  if (!row) return null;
  const { createdAt, updatedAt, ...stable } = row;
  requireTrace(canonical(stable) === canonical(registryRow()), 'Registration conflict');
  return stable;
}

async function assertDeployment(tx: Tx, env: Deployment, request: TraceChange) {
  requireTrace(env.tenantId === request.tenantId && env.environmentId === request.environmentId
    && /^[a-f0-9]{40}$/.test(env.source) && hash.parse(env.database) === await env.identify(tx)
    && Number(request.opensAt) < Number(request.closesAt));
}

async function inspect(tx: Tx, env: Deployment, raw: TraceChange) {
  const request = operation.parse(raw);
  await assertDeployment(tx, env, request);
  const current = await registry(tx);
  const common = {
    ...request, source: env.source, database: env.database,
    runtimeDigest: initializeAuthContract('v1').runtimeDigest,
  };
  const { clientId, scopes, operation: op } = request;
  if (op === 'REGISTER') {
    requireTrace(clientId === null && scopes.length === 0);
    if (!current) {
      requireTrace(await tx.machineAccessGrant.count({ where: target }) === 0
        && await tx.authSecurityAudit.count({ where: { eventType } }) === 0
        && await tx.machineClient.count({ where: { OR: [{ allowedResources: { has: trace } },
          { allowedScopes: { hasSome: registryRow().registeredScopes } }] } }) === 0);
    }
    return { ...common, target: null, expectedGrantVersion: null,
      historyDigest: null, before: current, after: registryRow() };
  }
  requireTrace(current && clientId !== null && (op === 'REVOKE') === (scopes.length === 0)
    && scopes.every((v, i) => current.registeredScopes.includes(v) && (i === 0 || scopes[i - 1] < v)));
  const client = await tx.machineClient.findUnique({
    where: { clientId },
    include: { principal: { include: { identityLifecycle: true } }, trustedProxy: true,
      accessGrants: { select: grantSelection } },
  });
  requireTrace(client && !client.trustedProxy && !client.allowedResources.length
    && !client.allowedScopes.length && client.accessGrants.length <= 1);
  const { principal } = client;
  requireTrace((principal.principalType === 'agent'
    ? !!principal.agentId && principal.identityLifecycle?.state === 'canonical'
    : principal.principalType === 'service' && principal.agentId === null));
  const before = client.accessGrants[0] ?? null;
  requireTrace(!before || (before.audienceId === trace && before.version >= 1
    && before.scopes.length > 0 && before.scopes.every((v, i) => current.registeredScopes.includes(v)
      && (i === 0 || before.scopes[i - 1] < v))));
  const changed = !before || canonical(before.scopes) !== canonical(scopes);
  requireTrace(op !== 'CREATE' || !before || !changed);
  requireTrace(op !== 'REPLACE' || !!before);
  if (op !== 'REVOKE' && (!before || scopes.some(s => !before.scopes.includes(s)))) {
    requireTrace(client.status === 'active' && principal.status === 'active'
      && await tx.machineClient.count({ where: { secretHash: client.secretHash } }) === 1);
  }
  const after = op === 'REVOKE' ? null : {
    machineClientId: client.id, ...target, scopes,
    version: before ? before.version + Number(changed) : 1,
  };
  return {
    ...common, expectedGrantVersion: before?.version ?? null,
    target: traceBinding(client),
    historyDigest: await historyDigest(tx, clientId), before, after,
  };
}
export type TracePlan = Awaited<ReturnType<typeof inspect>>;
const serial = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 5000 };
export function planTraceChange(db: PrismaClient, env: Deployment, input: TraceChange) {
  return db.$transaction(tx => inspect(tx, env, input), serial);
}

function command(plan: TracePlan): TraceChange {
  const { source, database, runtimeDigest, expectedGrantVersion, target: binding, before, after, historyDigest, ...request } = plan;
  return operation.parse(request);
}
async function receipt(tx: Tx, plan: TracePlan, signed: string) {
  const rows = await tx.authSecurityAudit.findMany({
    where: { eventType, requestCorrelationId: plan.changeId }, take: 2,
  });
  if (!rows.length) return null;
  const detail = rows[0].details as { planDigest: string; envelopeDigest: string; resultDigest: string };
  requireTrace(rows.length === 1 && detail.planDigest === digest(plan)
    && detail.envelopeDigest === digest(signed) && detail.resultDigest === digest(plan.after),
  'Migration identity conflict');
  return { auditId: rows[0].id, resultDigest: detail.resultDigest };
}

// The approval is independently pinned by the operator, not parsed from an OAuth request.
export interface ApprovedChange {
  planDigest: string;
  fence: string;
  trust: FenceTrust;
}
export function applyTraceChange(db: PrismaClient, env: Deployment, plan: TracePlan, approved: ApprovedChange) {
  const request = command(plan);
  requireTrace(approved.planDigest === digest(plan));
  return db.$transaction(async tx => {
    await assertDeployment(tx, env, request);
    const prior = await receipt(tx, plan, approved.fence);
    if (prior) return { ...prior, replay: true };
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${plan.changeId},0))::text`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${plan.clientId ?? trace},1))::text`;
    const check = () => verifyFence(plan, approved.fence, approved.trust, Date.now());
    const fence = check();
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${fence.closedEpoch},2))::text`;
    requireTrace(!await tx.authSecurityAudit.count({
      where: { eventType, details: { path: ['closedEpoch'], equals: fence.closedEpoch } },
    }) && !await tx.grantChangeAudit.count({ where: { migrationId: plan.changeId } }));
    const verified = await inspect(tx, env, request);
    requireTrace(canonical(verified) === canonical(plan), 'Migration prestate drift');
    const { before, after, target: binding } = verified;
    if (!binding) {
      if (!before) await tx.authAudience.create({ data: registryRow() });
      requireTrace(digest(await registry(tx)) === digest(after));
    } else {
      const key = { machineClientId: binding.machineClientId, ...target };
      const where = { machineClientId_audienceId: key };
      if (!after) {
        if (before) await tx.machineAccessGrant.delete({ where });
      } else if (!before) {
        await tx.machineAccessGrant.create({ data: after });
      } else if (after.version !== before.version) {
        await tx.machineAccessGrant.update({ where, data: { scopes: after.scopes, version: after.version } });
      }
      requireTrace(digest(await tx.machineAccessGrant.findUnique({ where, select: grantSelection })) === digest(after));
      await tx.grantChangeAudit.create({ data: {
        id: randomUUID(), migrationId: plan.changeId, sourceGitCommit: plan.source,
        clientId: plan.clientId!, operatorId: plan.operatorId, approvalRef: plan.approvalRef, reason: plan.reason,
        changeType: after ? (before ? 'replace' : 'create') : 'revoke',
        expectedGrantVersion: before?.version ?? null, resultingGrantVersion: after?.version ?? before?.version ?? 1,
        beforeValue: before ?? Prisma.DbNull, afterValue: after ?? Prisma.DbNull,
      } });
    }
    const holder = binding ? digest([plan.clientId, binding, after, await historyDigest(tx, plan.clientId!)]) : null;
    const audit = await tx.authSecurityAudit.create({ data: {
      eventType, result: 'success', requestCorrelationId: plan.changeId,
      details: { binding: holder, closedEpoch: fence.closedEpoch, planDigest: digest(plan), envelopeDigest: digest(approved.fence),
        operation: plan.operation, source: plan.source, approvalRef: plan.approvalRef, operatorId: plan.operatorId,
        resultDigest: digest(after), beforeDigest: digest(before) },
    } });
    check();
    return { auditId: audit.id, resultDigest: digest(after), replay: false };
  }, serial);
}

export function readTraceReceipt(db: PrismaClient, env: Deployment, plan: TracePlan, fence: string) {
  return db.$transaction(async tx => {
    await assertDeployment(tx, env, command(plan));
    return receipt(tx, plan, fence);
  }, serial);
}
