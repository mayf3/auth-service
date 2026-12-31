import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import fs from 'node:fs';
import { getV1AudienceDefinitions } from '../../src/lib/oauth/v1/contract.js';
import { generateClientSecret, hashClientSecret } from '../../src/lib/oauth/secret.js';
import { challenge, canonical, digest, requireTrace, trace } from '../../src/lib/oauth/v1/trace-fence.js';
import {
  applyTraceChange, planTraceChange, readTraceReceipt, type Deployment, type TraceChange, type TracePlan,
} from '../../src/lib/oauth/v1/trace-migration.js';
import type { Lab } from './trace-lab.js';

const workflow = 'svc-workflow';
const execute = ['workflow.execute'];
const read = ['workflow.read'];
const full = ['trace.causal.read', 'trace.inspect', 'trace.payload.read', 'trace.session.full'];
type Grant = [string, string[]];
type Identity = { clientId: string; secret: string; principalId: string; agentId?: string };
export type Subjects = Record<string, Identity>;
const standardFixtures: [string, string, Grant[]][] = [
  ['reader', 'a', [[trace, full]]],
  ['source', 'a', [[workflow, read]]],
  ['creator', 'b', [[workflow, execute]]],
  ['assignee', 'c', [[workflow, [...execute, ...read]]]],
  ['scheduler', 'd', [[workflow, read]]],
  ['assignee2', 'e', [[workflow, [...execute, ...read]]]],
  ['inspector', 'f', [[trace, ['trace.inspect']]]],
  ['forum', 'g', [['svc-forum', ['forum.read', 'forum.write']]]],
  ['kick', 'h', [[workflow, execute]]],
  ['admission', 'internal', [['identity-directory', ['auth.directory.read']], ['agent-directory', ['agent.directory.read']]]],
];

export function change(env: Deployment, operation: TraceChange['operation'], clientId: string | null, scopes: string[]) {
  const now = Date.now();
  return {
    operation, clientId, scopes, changeId: randomUUID(), tenantId: env.tenantId,
    environmentId: env.environmentId, operatorId: 'wti-ephemeral-migration',
    approvalRef: 'AWTA-ISOLATED-01/' + randomUUID(), reason: 'conformance',
    opensAt: String(now), closesAt: String(now + 300_000),
  };
}

export function persist(root: string, name: string, record: unknown) {
  const file = root + '/' + name;
  const fd = fs.openSync(file, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, canonical(record));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  const dir = fs.openSync(root, 'r');
  try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
  return () => {
    const text = fs.readFileSync(file, 'utf8');
    requireTrace(text === canonical(record));
    return JSON.parse(text);
  };
}

// Before any listener exists. No capability to sign a later, live revocation.
// Each initial mutation has its own closed epoch, pinned DB, readback and plan.
export function bootstrapApproval(lab: Lab, plan: TracePlan, isSealed: () => boolean) {
  requireTrace(isSealed());
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const closedAt = String(Date.now());
  const closedEpoch = randomUUID();
  const closure = { closedAt, closedEpoch, changeId: plan.changeId, database: plan.database,
    phase: 'before-first-listener', issuerCount: 0, deliveryCount: 0, pgPid: lab.pgPid };
  const current = persist(lab.root, closedEpoch + '.closed', closure);
  const signerKeyId = 'isolated-bootstrap-' + randomUUID();
  const envelope = { kind: 'FENCE', signerKeyId, body: { ...challenge(plan), closedEpoch,
    closureDigest: digest(closure), issuedAt: closedAt, expiresAt: plan.closesAt } };
  const signature = sign(null, Buffer.from(canonical(envelope)), privateKey).toString('base64url');
  return { planDigest: digest(plan), fence: canonical({ ...envelope, signature }),
    trust: { signerKeyId, publicKey, currentClosure(epoch: string) {
      requireTrace(epoch === closedEpoch && isSealed());
      return { record: current(), closedAt };
    } } };
}

export async function auditMigration(lab: Lab, env: Deployment, plan: TracePlan, approved: ReturnType<typeof bootstrapApproval>) {
  const receipt = await applyTraceChange(lab.node, env, plan, approved);
  const result = await readTraceReceipt(lab.verifier, {
    ...env, identify: tx => lab.identity(tx, 'wti_reader'),
  }, plan, approved.fence);
  requireTrace(result?.auditId === receipt.auditId && result.resultDigest === digest(plan.after));
  return receipt;
}

export async function provision(lab: Lab, env: Deployment, isSealed: () => boolean,
  resolver = false, profile?: 'podcast-five') {
  const fixtures = [...standardFixtures];
  if (profile !== undefined) {
    requireTrace(profile === 'podcast-five' && resolver === true);
    // Fixed synthetic agents only. No caller-supplied identity or grant.
    for (const [name, alias] of [['assignee3', 'i'], ['assignee4', 'j'], ['assignee5', 'k']]) {
      fixtures.push([name, alias, [[workflow, [...execute, ...read]]]]);
    }
  }
  if (resolver) fixtures.push(['resolver', 'd', [['agent-principal-resolution', ['auth.agent.resolve']]]]);
  const registry = getV1AudienceDefinitions();
  const ids = new Map<string, string>();
  const credentials: Subjects = {};
  const rootId = randomBytes(6).toString('hex');
  const db = lab.node;
  const traceGrants: [string, string[]][] = [];
  await db.$transaction(async tx => {
    requireTrace(isSealed() && await lab.identity(tx, 'wti_writer') === env.database
      && await tx.machineClient.count() === 0 && await tx.authAudience.count() === 0);
    for (const row of registry) {
      if (![workflow, 'svc-forum', 'identity-directory', 'agent-directory'].includes(row.audienceId)
        && !(resolver && row.audienceId === 'agent-principal-resolution')) continue;
      await tx.authAudience.create({ data: { ...row, registeredScopes: [...row.registeredScopes],
        acceptedPrincipalTypes: [...row.acceptedPrincipalTypes], version: 1 } });
      await tx.authSecurityAudit.create({ data: { eventType: 'isolated.test.registry', result: 'success',
        details: { source: env.source, audienceId: row.audienceId, digest: digest(row) } } });
    }
    for (const [name, alias, grants] of fixtures) {
      const agentId = alias === 'internal' ? undefined : 'agt_wti-' + rootId + '-' + alias;
      if (!ids.has(alias)) {
        const identity = await tx.machinePrincipal.create({ data: {
          principalType: agentId ? 'agent' : 'service', agentId,
          ...(agentId && { identityLifecycle: { create: {
            state: 'canonical', revision: 1n, evidenceRef: 'AWTA-ISOLATED-01/' + agentId,
          } } }),
        } });
        ids.set(alias, identity.id);
      }
      const principalId = ids.get(alias)!;
      const clientId = 'mc_' + randomBytes(18).toString('base64url');
      const secret = generateClientSecret();
      const client = await tx.machineClient.create({ data: {
        machinePrincipalId: principalId, clientId, allowedResources: [], allowedScopes: [],
        secretHash: hashClientSecret(secret),
      } });
      credentials[name] = { clientId, principalId, ...(agentId && { agentId }), secret };
      for (const [audienceId, scopes] of grants) {
        if (audienceId === trace) {
          traceGrants.push([clientId, [...scopes]]);
          continue;
        }
        const row = registry.find(a => a.audienceId === audienceId);
        requireTrace(row?.machineAccessEnabled && row.acceptedPrincipalTypes.includes(agentId ? 'agent' : 'service')
          && scopes.every(s => row.registeredScopes.includes(s)));
        const projection = { machineClientId: client.id, audienceId, scopes, version: 1 };
        await tx.machineAccessGrant.create({ data: projection });
        await tx.grantChangeAudit.create({ data: {
          migrationId: randomUUID(), sourceGitCommit: env.source, operatorId: 'wti-isolated',
          approvalRef: 'AWTA-ISOLATED-01/' + name, reason: 'synthetic fixture', clientId,
          changeType: 'create', resultingGrantVersion: 1, afterValue: projection,
        } });
      }
    }
  }, { isolationLevel: 'Serializable', timeout: 15000 });
  for (const request of [change(env, 'REGISTER', null, []),
    ...traceGrants.map(([id, scopes]) => change(env, 'CREATE', id, scopes))]) {
    const plan = await planTraceChange(db, env, request);
    await auditMigration(lab, env, plan, bootstrapApproval(lab, plan, isSealed));
  }
  for (const [name, , grants] of fixtures) {
    const client = await lab.verifier.machineClient.findUniqueOrThrow({
      where: { clientId: credentials[name].clientId }, include: { accessGrants: true, principal: true },
    });
    requireTrace(client.machinePrincipalId === credentials[name].principalId
      && (client.principal.agentId ?? undefined) === credentials[name].agentId
      && !client.allowedResources.length && !client.allowedScopes.length
      && client.accessGrants.length === grants.length && grants.every(([audience, scopes]) =>
        client.accessGrants.some(g => g.audienceId === audience && g.version === 1
          && canonical(g.scopes) === canonical(scopes))));
    if (name === 'resolver') {
      const audits = await lab.verifier.grantChangeAudit.findMany({
        where: { clientId: client.clientId }, select: { sourceGitCommit: true, afterValue: true },
      });
      requireTrace(audits.length === 1 && audits[0].sourceGitCommit === env.source
        && canonical(audits[0].afterValue) === canonical({
          machineClientId: client.id, audienceId: 'agent-principal-resolution',
          scopes: ['auth.agent.resolve'], version: 1,
        }));
    }
  }
  return credentials;
}
