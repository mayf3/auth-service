import { type Identity, principal, requireFact, Refusal } from './protocol.js';

// Prisma interactive transaction boundary. These are closed statements; all identifiers
// from requests or the approved installation are bound as parameters, never SQL text.
interface Reader {
  $executeRawUnsafe(sql: string): PromiseLike<number>;
  $queryRawUnsafe(sql: string, ...params: string[]): PromiseLike<unknown>;
}
export interface StateFDatabase {
  $transaction<T>(fn: (reader: Reader) => Promise<T>, options: {
    isolationLevel: 'RepeatableRead'; timeout: number; maxWait: number;
  }): Promise<T>;
}
export interface Source { database: string; role: string }
export interface Target { clientId: string; agentId: string }
export type Outcome =
  | { state: 'ABSENT' | 'REVOKED' | 'MISMATCH' | 'PRINCIPAL_DISABLED' }
  | { state: 'MATCH'; client_id: string; agent_id: string };

const database = `SELECT current_database()::text AS db, current_user::text AS role,
  current_setting('transaction_read_only') AS ro, current_setting('transaction_isolation') AS isolation,
  current_setting('row_security') AS rls, pg_is_in_recovery() AS standby`;

// Exact 1.18.0 management audience. Missing, stale or malformed rights never admit a target query.
const caller = `SELECT c.client_id AS client, c.machine_principal_id::text AS principal,
  c.status::text AS "clientStatus", p.status::text AS "principalStatus",
  p.principal_type::text AS kind, p.agent_id IS NULL AS "serviceOnly",
  (g.version > 0 AND g.scopes = ARRAY['auth.identity.provision']::text[]
    AND a.audience_id = 'svc-auth' AND a.resource_service = 'svc-auth' AND a.scope_namespace = 'auth'
    AND a.accepted_principal_types = ARRAY['service']::text[]
    AND a.registered_scopes = ARRAY['auth.identity.provision']::text[]
    AND a.machine_access_enabled AND NOT a.human_access_enabled AND NOT a.delegated_access_enabled
    AND a.freeze_ready AND a.status::text = 'active' AND a.version = 1) AS "grantMatches"
  FROM public.machine_clients c JOIN public.machine_principals p ON p.id = c.machine_principal_id
  JOIN public.machine_access_grants g ON g.machine_client_id = c.id AND g.audience_id = 'svc-auth'
  JOIN public.auth_audiences a ON a.audience_id = g.audience_id
  WHERE c.client_id = $1 AND p.id = $2::uuid LIMIT 2`;

// A broken relation must remain distinguishable from a confirmed empty client query.
const known = `SELECT c.client_id AS client, c.machine_principal_id::text AS principal,
  p.id::text AS "linkedPrincipal", c.external_ref AS "clientRef", p.external_ref AS "principalRef",
  c.status::text AS "clientStatus", p.status::text AS "principalStatus",
  p.principal_type::text AS kind, p.agent_id AS agent
  FROM public.machine_clients c LEFT JOIN public.machine_principals p ON p.id = c.machine_principal_id
  WHERE c.client_id = $1 LIMIT 2`;

function single(rows: unknown) {
  requireFact(Array.isArray(rows) && rows.length === 1 && rows[0] && typeof rows[0] === 'object');
  return rows[0] as Record<string, unknown>;
}
function classify(rows: unknown, expected: Target): Outcome {
  if (Array.isArray(rows) && rows.length === 0) return { state: 'ABSENT' };
  const row = single(rows);
  requireFact(row.client === expected.clientId && typeof row.principal === 'string'
    && principal.test(row.principal) && row.linkedPrincipal === row.principal
    && (row.clientStatus === 'active' || row.clientStatus === 'revoked')
    && (row.principalStatus === 'active' || row.principalStatus === 'disabled')
    && (row.kind === 'agent' || row.kind === 'service'));
  if (row.clientStatus === 'revoked') return { state: 'REVOKED' };
  if (row.kind !== 'agent') return { state: 'MISMATCH' };
  const observed = [row.agent, row.clientRef, row.principalRef];
  const desired = [expected.agentId, 'agentcore:v1:client:' + expected.agentId,
    'agentcore:v1:principal:' + expected.agentId];
  if (observed.some((v, i) => typeof v === 'string' && v.length > 0 && v !== desired[i])) {
    return { state: 'MISMATCH' };
  }
  requireFact(observed.every((v, i) => v === desired[i]));
  if (row.principalStatus === 'disabled') return { state: 'PRINCIPAL_DISABLED' };
  return { state: 'MATCH', client_id: expected.clientId, agent_id: expected.agentId };
}

export async function readKnownClient(db: StateFDatabase, source: Source, actor: Identity,
  expected: Target, deadline: number, check: () => void): Promise<Outcome> {
  const remaining = () => {
    const ms = Math.floor(deadline - performance.now());
    requireFact(ms > 0, 504);
    return ms;
  };
  const timeout = remaining();
  try {
    return await db.$transaction(async tx => {
      check();
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      await tx.$executeRawUnsafe('SET LOCAL row_security = off');
      const state = single(await tx.$queryRawUnsafe(database));
      requireFact(state.db === source.database && state.role === source.role && state.ro === 'on'
        && state.isolation === 'repeatable read' && state.rls === 'off' && state.standby === false);
      check();
      const rows = await tx.$queryRawUnsafe(caller, actor.clientId, actor.principalId);
      requireFact(Array.isArray(rows) && rows.length <= 1);
      requireFact(rows.length, 403);
      const who = single(rows);
      requireFact(who.client === actor.clientId && who.principal === actor.principalId
        && who.clientStatus === 'active' && who.principalStatus === 'active' && who.kind === 'service'
        && who.serviceOnly === true && who.grantMatches === true, 403);
      check();
      const result = await tx.$queryRawUnsafe(known, expected.clientId);
      check();
      return classify(result, expected);
    }, { isolationLevel: 'RepeatableRead', timeout, maxWait: timeout });
  } catch (error) {
    if (error instanceof Refusal) throw error;
    const code = (error as { code?: string } | null)?.code;
    if (code === 'P1008' || code === 'P2024' || code === 'ETIMEDOUT' || code === '57014') throw new Refusal(504);
    throw new Refusal(503);
  }
}
