/**
 * HR Onboarding Controlled Provisioning (CTR-HRPROV-001..007).
 *
 * POST /api/v1/hr-onboarding/provision
 *
 * The last mile of hr-agent-onboarding-v1 v3: after the Owner approves
 * create_new and the instance reaches `provision_core_and_feishu`, this
 * endpoint issues the Auth MachinePrincipal + MachineClient and atomically
 * persists them into agent-core's credentials file — running as the authsvc
 * runtime identity, so neither HR助手 nor any LLM process ever touches
 * authsvc's .env, the credentials file, or any database directly.
 *
 * Strong gate (CTR-HRPROV-001): the caller presents an authsvc-issued
 * svc-workflow access token; the server re-verifies the onboarding instance
 * in real time via the svc-workflow API:
 *   - instance is not cancelled and its version is PUBLISHED,
 *   - the instance lives in the onboarding domain (the only home of the
 *     hr-agent-onboarding-v1 definition),
 *   - the current node is `provision_core_and_feishu` (reachable ONLY via
 *     the owner's create_new approval — the gate never trusts body flags),
 *   - the caller's principal is a DOMAIN_OWNER of the instance's domain
 *     (checked against svc-workflow's own /principals/me/domains projection).
 * Any miss → 403 with a non-sensitive code; nothing is provisioned.
 *
 * Secret hygiene (CTR-HRPROV-004/005): the clientSecret is captured once,
 * written atomically into the credentials file (temp+rename, 0640), and is
 * never logged, returned, or included in any error path.
 *
 * Idempotency (CTR-HRPROV-003): external_ref = `hr-onboarding:{instance_id}`
 * — replay returns the same principal_id/client_id with `replayed: true`.
 */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../utils/async-handler.js';
import { prisma } from '../lib/prisma.js';
import {
  createOrGetPrincipal,
  createOrGetClient,
} from '../lib/oauth/v1/idempotent.js';
import {
  signWorkflowAccessToken,
  verifyWorkflowToken,
  DEFAULT_WORKFLOW_TTL,
} from '../lib/oauth/workflow-signer.js';
import { WORKFLOW_AUDIENCE } from '../lib/oauth/workflow-keyring.js';
import { auditLog } from '../lib/oauth/audit.js';

export function signCallerScopedToken(sub: string, agentId: string, clientId: string, scope: string): string {
  return signWorkflowAccessToken({ principalId: sub, agentId, clientId, scope, ttl: DEFAULT_WORKFLOW_TTL });
}

export const hrOnboardingProvisioningRouter = Router();

const SVC_WORKFLOW_BASE = process.env.SVC_WORKFLOW_INTERNAL_BASE ?? 'http://127.0.0.1:8989';
const CREDENTIALS_FILE = process.env.AGENT_CREDENTIALS_FILE ?? '/usr/local/libexec/agent-core/config/agent-credentials.json';
const ONBOARDING_DOMAIN_ID = process.env.HR_ONBOARDING_DOMAIN_ID ?? '5318a25d-6613-48d0-928a-7631ab58c378';
const PROVISION_NODE_KEY = 'provision_core_and_feishu';

const ProvisionRequestSchema = z.object({
  body: z.object({
    onboarding_instance_id: z.string().uuid(),
    agent_id: z.string().min(3).regex(/^agt_[A-Za-z0-9_-]+$/),
    display_name: z.string().min(2),
    owner_user_id: z.string().min(1),
    target_domain_id: z.string().uuid(),
    resources: z.array(z.string()).default(['svc-workflow']),
    scopes: z.array(z.string()).default(['workflow.read', 'workflow.execute']),
  }),
});

interface WorkflowInstanceView {
  instance: {
    workflow_instance_id: string;
    domain_id: string;
    definition_version_id: string;
    definition_version_status?: string;
    cancelled: boolean;
  };
  current_node?: { node_key?: string } | null;
  current_visit?: { node_visit_id?: string } | null;
}

/** Internal svc-workflow access: authsvc signs a short-lived token for the
 *  caller's own principal (already proven by verification above). Injectable
 *  so tests never need the keyring. */
export type MeTokenSigner = (sub: string, agentId: string, clientId: string, scope: string) => string;

/** CTR-HRPROV-001 — live strong gate; every fact fetched, none trusted. */
export async function loadOnboardingGateState(
  callerToken: string,
  meToken: string,
  instanceId: string,
): Promise<{ view: WorkflowInstanceView; callerOwnsDomain: boolean }> {
  const h = { authorization: `Bearer ${callerToken}` };
  const instRes = await fetch(`${SVC_WORKFLOW_BASE}/internal/v1/workflow-instances/${instanceId}`, { headers: h });
  if (!instRes.ok) {
    throw Object.assign(new Error(`instance_not_found:${instRes.status}`), { statusCode: 404 });
  }
  const view = (await instRes.json()) as WorkflowInstanceView;
  // /principals/me/domains returns the caller's domain/role projections —
  // DOMAIN_OWNER on the instance's domain is the authority we require.
  const meRes = await fetch(`${SVC_WORKFLOW_BASE}/internal/v1/principals/me/domains`, {
    headers: { authorization: `Bearer ${meToken}` },
  });
  let callerOwnsDomain = false;
  if (meRes.ok) {
    const me = (await meRes.json()) as Array<{ domain_id?: string; domainId?: string; role_key?: string; roleKey?: string }>;
    for (const row of Array.isArray(me) ? me : []) {
      const dom = row.domain_id ?? row.domainId;
      const role = row.role_key ?? row.roleKey;
      if (dom === view.instance.domain_id && role === 'DOMAIN_OWNER') callerOwnsDomain = true;
    }
  }
  return { view, callerOwnsDomain };
}

export interface GateVerdict {
  ok: boolean;
  code: string;
}

/** Pure gate predicate over fetched state — unit-testable without HTTP. */
export function evaluateOnboardingGate(
  view: WorkflowInstanceView,
  opts: { onboardingDomainId: string; callerOwnsDomain: boolean },
): GateVerdict {
  const inst = view.instance;
  if (inst.cancelled) return { ok: false, code: 'instance_cancelled' };
  if ((inst.definition_version_status ?? 'PUBLISHED') !== 'PUBLISHED') {
    return { ok: false, code: 'version_not_published' };
  }
  if (inst.domain_id !== opts.onboardingDomainId) {
    return { ok: false, code: 'not_onboarding_domain' };
  }
  const nodeKey = view.current_node?.node_key;
  if (nodeKey !== PROVISION_NODE_KEY) {
    return { ok: false, code: `node_not_provision:${nodeKey ?? 'none'}` };
  }
  if (!opts.callerOwnsDomain) {
    return { ok: false, code: 'caller_not_domain_owner' };
  }
  return { ok: true, code: 'gate_pass' };
}

/** CTR-HRPROV-004 — atomic write-back preserving 0640; injectable fs for tests. */
export function updateCredentialsFileAtomically(
  fsMod: Pick<typeof import('node:fs'), 'readFileSync' | 'writeFileSync' | 'renameSync' | 'chmodSync'>,
  path: string,
  agentId: string,
  entry: { clientId: string; clientSecret: string },
): boolean {
  let current: any = { credentials: {} };
  try {
    current = JSON.parse(fsMod.readFileSync(path, 'utf8'));
    if (!current.credentials || typeof current.credentials !== 'object') current.credentials = {};
  } catch {
    // Missing/corrupt envelope → fresh envelope; rename keeps 0640.
    current = { credentials: {} };
  }
  current.credentials[agentId] = {
    ...(current.credentials[agentId] ?? {}),
    clientId: entry.clientId,
    clientSecret: entry.clientSecret,
  };
  const tmp = `${path}.tmp-provision-${process.pid}`;
  fsMod.writeFileSync(tmp, JSON.stringify(current, null, 2), { mode: 0o640 });
  fsMod.chmodSync(tmp, 0o640);
  fsMod.renameSync(tmp, path);
  return true;
}

hrOnboardingProvisioningRouter.post(
  '/v1/hr-onboarding/provision',
  asyncHandler(async (req, res) => {
    const parsed = ProvisionRequestSchema.safeParse({ body: req.body ?? {} });
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_input', detail: parsed.error.issues.map((i) => i.path.join('.')).join(',') });
      return;
    }
    const b = parsed.data.body;

    // CTR-HRPROV-002 — caller identity from an authsvc-issued svc-workflow
    // token (machine or human-originated; both carry sub/agent_id/client_id).
    let caller: { sub: string; agentId: string; clientId: string };
    try {
      const payload = verifyWorkflowToken(String(req.header('authorization') ?? '').replace(/^Bearer\s+/i, ''));
      if (payload.aud !== WORKFLOW_AUDIENCE) throw new Error('audience');
      caller = { sub: payload.sub, agentId: payload.agent_id, clientId: payload.client_id };
    } catch {
      res.status(401).json({ error: 'invalid_caller_token' });
      return;
    }

    // CTR-HRPROV-001 — live strong gate against svc-workflow.
    let gate: { view: WorkflowInstanceView; callerOwnsDomain: boolean };
    const signMe: MeTokenSigner = (sub, agentId, clientId, scope) =>
      signCallerScopedToken(sub, agentId, clientId, scope);
    try {
      gate = await loadOnboardingGateState(
        String(req.header('authorization') ?? '').replace(/^Bearer\s+/i, ''),
        signCallerScopedToken(caller.sub, caller.agentId, caller.clientId, 'workflow.read'),
        b.onboarding_instance_id,
      );
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode ?? 502;
      res.status(statusCode === 404 ? 404 : 502).json({ error: 'gate_state_unavailable' });
      return;
    }
    const verdict = evaluateOnboardingGate(gate.view, {
      onboardingDomainId: ONBOARDING_DOMAIN_ID,
      callerOwnsDomain: gate.callerOwnsDomain,
    });
    if (!verdict.ok) {
      auditLog({
        timestamp: new Date().toISOString(),
        type: 'hr_onboarding_provision.rejected',
        requestId: b.onboarding_instance_id,
        agentId: b.agent_id,
        error: verdict.code,
        success: false,
      });
      res.status(403).json({ error: 'gate_rejected', code: verdict.code });
      return;
    }

    // CTR-HRPROV-003 — idempotent identity creation; secret captured once.
    const externalRef = `hr-onboarding:${b.onboarding_instance_id}`;
    const principal = await createOrGetPrincipal({
      externalRef,
      principalType: 'agent',
      displayName: b.display_name,
      ownerUserId: b.owner_user_id || undefined,
    });
    const client = await createOrGetClient({ externalRef, principalId: principal.id });
    if (!client.secret) {
      res.status(200).json({
        principal_id: principal.id,
        agent_id: b.agent_id,
        client_id: client.clientId,
        credentials_file_updated: false,
        replayed: true,
      });
      return;
    }

    // Machine grant: minimal scopes against svc-workflow only.
    const audience = await prisma.authAudience.findFirst({ where: { audienceId: WORKFLOW_AUDIENCE } });
    if (audience) {
      await prisma.machineAccessGrant.upsert({
        where: { machineClientId_audienceId: { machineClientId: client.id, audienceId: audience.audienceId } },
        create: { machineClientId: client.id, audienceId: audience.audienceId, scopes: b.scopes },
        update: { scopes: b.scopes },
      });
    }

    // CTR-HRPROV-004 — atomic credentials write-back as authsvc; the secret
    // never leaves this block (no log, no response, no error string).
    let fileUpdated = false;
    try {
      const fs = await import('node:fs');
      fileUpdated = updateCredentialsFileAtomically(fs, CREDENTIALS_FILE, b.agent_id, {
        clientId: client.clientId,
        clientSecret: client.secret,
      });
    } catch {
      auditLog({
        timestamp: new Date().toISOString(),
        type: 'hr_onboarding_provision.credentials_write_failed',
        requestId: b.onboarding_instance_id,
        agentId: b.agent_id,
        clientId: client.clientId,
        success: false,
      });
      res.status(500).json({ error: 'credentials_write_failed', principal_id: principal.id, client_id: client.clientId });
      return;
    }

    // CTR-HRPROV-005 — minimal response; no secret field anywhere.
    auditLog({
      timestamp: new Date().toISOString(),
      type: 'hr_onboarding_provision.provisioned',
      requestId: b.onboarding_instance_id,
      agentId: b.agent_id,
      principalId: principal.id,
      clientId: client.clientId,
      resource: `credentials_file_updated=${fileUpdated}`,
      success: true,
    });
    res.status(201).json({
      principal_id: principal.id,
      agent_id: b.agent_id,
      client_id: client.clientId,
      credentials_file_updated: fileUpdated,
    });
  }),
);
