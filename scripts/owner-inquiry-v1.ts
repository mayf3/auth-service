// Offline only. Every invocation performs at most one transaction. No fallback
// to backfill, machine administration, dotenv, a remote credential or a retry.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { generateClientSecret, hashClientSecret, verifyClientSecret } from '../src/lib/oauth/secret.js';
import { initializeAuthContract } from '../src/lib/oauth/v1/contract.js';
import {
  checkMandate, digest, eventPrefix, history, InquiryRefusal, mandateSchema,
  registryRow, requireState, resource, scope, transition, verifyProjection,
  type Mandate, type Receipt, type Store, type Target,
} from '../src/lib/oauth/v1/owner-inquiry.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const filename = 'owner-inquiry.client.json';
const staged = 'pending.owner-inquiry.client.json';
const approvalSchema = z.object({
  operation_id: z.string().uuid(), plan_sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const commands = z.enum(['identify', 'plan', 'apply', 'readback']);
type Command = z.infer<typeof commands>;
type Settings = { control: string; recipient: string; source: string };
type Client = NonNullable<Awaited<ReturnType<typeof verifyProjection>>>;
const security = fs.constants.O_NOFOLLOW;

function checkedDirectory(value: string) {
  requireState(path.isAbsolute(value) && path.resolve(value) === fs.realpathSync(value)
    && path.resolve(value) !== path.resolve(root)
    && !path.resolve(value).startsWith(path.resolve(root) + path.sep), 'DIRECTORY_REFUSED');
  for (let d = path.resolve(value); d !== path.dirname(d); d = path.dirname(d)) {
    requireState(!fs.existsSync(path.join(d, '.git')), 'GIT_DIRECTORY_REFUSED');
  }
  const stat = fs.lstatSync(value);
  requireState(stat.isDirectory() && stat.uid === process.getuid?.()
    && (stat.mode & 0o7777) === 0o700, 'DIRECTORY_REFUSED');
  const exact = fs.lstatSync(value, { bigint: true });
  return { path: path.resolve(value), dev: String(exact.dev), ino: String(exact.ino),
    birth: String(exact.birthtimeNs), uid: String(exact.uid) };
}
function custodyBinding({ control, recipient }: Settings) {
  const staging = checkedDirectory(control);
  const delivery = checkedDirectory(recipient);
  requireState(staging.dev === delivery.dev && staging.ino !== delivery.ino, 'CUSTODY_DIRECTORY_REFUSED');
  return digest({ staging, delivery, filename });
}
function readProtected(file: string) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | security | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    requireState(stat.isFile() && stat.nlink === 1 && stat.uid === process.getuid?.()
      && (stat.mode & 0o7777) === 0o600 && stat.size <= 16384, 'FILE_REFUSED');
    const source = fs.readFileSync(fd, 'utf8').trim();
    const value: unknown = JSON.parse(source);
    requireState(JSON.stringify(value) === source, 'NON_CANONICAL_JSON');
    return value;
  } finally { fs.closeSync(fd); }
}
function syncDir(location: string) {
  const fd = fs.openSync(location, fs.constants.O_RDONLY | security | fs.constants.O_DIRECTORY);
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function createOnce(dir: string, name: string, content: unknown) {
  const fd = fs.openSync(path.join(dir, name),
    fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | security, 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(content), 'utf8');
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  syncDir(dir);
}
function verifyCustody(file: string, target: Target, client: Client) {
  const credential = z.object({ connector_subject: z.literal(target.principal_id),
    client_id: z.literal(target.client_id), client_secret: z.string().regex(/^[a-zA-Z0-9_-]{43}$/),
  }).strict().parse(readProtected(file));
  requireState(verifyClientSecret(credential.client_secret, client.secretHash), 'CUSTODY_REFUSED');
}

function artifacts() {
  const git = (...args: string[]) => execFileSync('/usr/bin/git', ['--no-optional-locks', '-C', root, ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  requireState(process.cwd() === path.resolve(root) && !git('status', '--porcelain')
    && git('ls-files', '--', 'scripts/owner-inquiry-v1.ts') === 'scripts/owner-inquiry-v1.ts', 'SOURCE_REFUSED');
  const source = git('rev-parse', 'HEAD');
  const runtime = initializeAuthContract('v1');
  requireState(runtime.contractVersion === '1.17.0'
    && runtime.runtimeDigest === '65682218cdc41362d058930fd8dc72ee0bf4db9e6a3ec1c72ad68b0c1c0bf9d9', 'BUILD_REFUSED');
  return source;
}

async function identity(tx: Store, settings: Settings) {
  const rows = await tx.$queryRaw`SELECT current_database() AS db, current_user AS role,
    inet_server_addr()::text AS address, inet_server_port() AS port,
    (SELECT oid::text FROM pg_database WHERE datname = current_database()) AS oid`;
  return { source_git_commit: settings.source, database_digest: digest(rows),
    runtime_digest: initializeAuthContract('v1').runtimeDigest };
}

// Non-target projections stay inside PostgreSQL. Never export their identifiers,
// verifier material or legacy values. Compare before and after in the same snapshot.
async function unaffected(tx: Store, t: Target): Promise<string> {
  const [row] = await tx.$queryRaw<{ fingerprint: string }[]>`
    WITH non_targets AS (
      SELECT 'audience' AS kind, to_jsonb(a) AS value FROM auth_audiences a WHERE audience_id <> ${resource}
      UNION ALL SELECT 'principal', to_jsonb(p) FROM machine_principals p WHERE id <> ${t.principal_id}::uuid
      UNION ALL SELECT 'client', to_jsonb(c) - 'secret_hash' FROM machine_clients c WHERE id <> ${t.machine_client_id}::uuid
      UNION ALL SELECT 'grant', to_jsonb(g) FROM machine_access_grants g WHERE machine_client_id <> ${t.machine_client_id}::uuid
      UNION ALL SELECT 'proxy', to_jsonb(p) FROM trusted_proxies p
      UNION ALL SELECT 'accepted', to_jsonb(p) FROM proxy_accepted_subject_audiences p
      UNION ALL SELECT 'delegation', to_jsonb(d) FROM delegation_grants d
      UNION ALL SELECT 'human_grant', to_jsonb(h) FROM human_audience_grants h
    ) SELECT encode(sha256(convert_to(COALESCE(string_agg(kind || value::text, E'\\n'
       ORDER BY kind, value::text), ''), 'UTF8')), 'hex') AS fingerprint FROM non_targets`;
  return row.fingerprint;
}

function witness(r: Receipt) {
  return { operation_id: r.mandate.operation_id, phase: r.mandate.phase, plan_sha256: r.plan_sha256,
    receipt_sha256: digest(r), timestamp: r.timestamp };
}

async function mutate(tx: Store, m: Mandate, control: string, client: Client | null) {
  const { machine_client_id, principal_id, client_id } = m.target;
  const grant = { machineClientId: machine_client_id, audienceId: resource, scopes: [scope], version: 1 };
  if (m.phase === 'registry') {
    await tx.authAudience.create({ data: registryRow() });
    return;
  }
  if (m.phase !== 'supply' && m.phase !== 'revoke') return;
  if (m.phase === 'supply') {
    const secret = generateClientSecret();
    createOnce(control, staged, { connector_subject: principal_id, client_id, client_secret: secret });
    await tx.machinePrincipal.create({ data: { id: principal_id, principalType: 'service' } });
    await tx.machineClient.create({ data: { id: machine_client_id, machinePrincipalId: principal_id, clientId: client_id,
      secretHash: hashClientSecret(secret), allowedResources: [], allowedScopes: [] } });
    await tx.machineAccessGrant.create({ data: grant });
  } else {
    requireState(client);
    const now = new Date();
    requireState((await tx.machineClient.updateMany({
      where: { id: machine_client_id, clientId: client_id, machinePrincipalId: principal_id, status: 'active' },
      data: { status: 'revoked', revokedAt: now },
    })).count === 1);
    requireState((await tx.machinePrincipal.updateMany({
      where: { id: principal_id, status: 'active', principalType: 'service', agentId: null },
      data: { status: 'disabled', disabledAt: now },
    })).count === 1);
    requireState((await tx.machineAccessGrant.deleteMany({ where: {
      ...grant, scopes: { equals: grant.scopes },
    } })).count === 1);
  }
  const create = m.phase === 'supply';
  const before = client?.accessGrants[0];
  await tx.grantChangeAudit.create({ data: {
    id: m.operation_id, migrationId: m.migration_id + '-' + m.phase, sourceGitCommit: m.source_git_commit,
    operatorId: m.operator_id, approvalRef: m.approval_ref, reason: m.reason, clientId: client_id,
    changeType: create ? 'create' : 'revoke', expectedGrantVersion: create ? null : 1, resultingGrantVersion: 1,
    beforeValue: before ? { ...grant, createdAt: before.createdAt.toISOString(), updatedAt: before.updatedAt.toISOString() }
      : Prisma.DbNull,
    afterValue: create ? grant : Prisma.DbNull,
  } });
}

async function execute(db: PrismaClient, settings: Settings, cmd: Command) {
  if (cmd === 'identify') return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    return identity(tx, settings);
  });
  const { control, recipient } = settings;
  checkedDirectory(control);
  const m = mandateSchema.parse(readProtected(path.join(control, 'mandate.json')));
  const approval = cmd === 'plan' ? null : approvalSchema.parse(readProtected(path.join(control, 'approval.json')));
  const sourceFile = path.join(control, staged);
  const destination = path.join(recipient, filename);
  const custody_sha256 = m.phase === 'registry' || m.phase === 'revoke' ? null : custodyBinding(settings);
  let publish = false;
  const result = await db.$transaction(async (tx) => {
    if (cmd === 'apply') {
      await tx.$executeRaw`SET LOCAL lock_timeout = '2000ms'`;
      // Take table locks before selecting a serializable snapshot. Avoid a
      // waiting writer seeing its predecessor's pre-commit projection.
      await tx.$executeRaw`LOCK TABLE auth_audiences, machine_principals, machine_clients, machine_access_grants,
        grant_change_audits, auth_security_audits IN SHARE ROW EXCLUSIVE MODE`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(813947217)`;
    } else {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    }
    const observed = await identity(tx, settings);
    requireState(observed.database_digest === m.database_digest && observed.source_git_commit === m.source_git_commit
      && observed.runtime_digest === m.runtime_digest, 'BUILD_OR_DATABASE_REFUSED');
    const triggers = await tx.$queryRaw<{ ok: boolean }[]>`
      SELECT count(*) = 2 AS ok FROM pg_trigger
      WHERE tgenabled IN ('O','A') AND NOT tgisinternal AND tgtype = 27
        AND tgfoid = 'reject_auth_audit_mutation()'::regprocedure
        AND ((tgrelid = 'auth_security_audits'::regclass AND tgname = 'auth_security_audits_immutable')
          OR (tgrelid = 'grant_change_audits'::regclass AND tgname = 'grant_change_audits_immutable'))`;
    requireState(triggers[0]?.ok, 'IMMUTABILITY_REFUSED');
    const prior = await history(tx);
    const previous = prior.at(-1) ?? null;
    const stage = previous?.mandate.phase ?? null;
    if (m.phase === 'deliver' || m.phase === 'acknowledge') {
      requireState(previous?.custody_sha256 === custody_sha256, 'CUSTODY_BINDING_REFUSED');
    }
    const client = await verifyProjection(tx, m.target, stage);
    const match = prior.find((r) => r.mandate.operation_id === m.operation_id);
    if (match) {
      requireState(match === previous && match.custody_sha256 === custody_sha256 && isDeepStrictEqual(match.mandate, m)
        && (!approval || (approval.operation_id === m.operation_id && approval.plan_sha256 === match.plan_sha256)),
      'STALE_OR_CONFLICTING_REPLAY');
      if (stage === 'supply' || stage === 'deliver' || stage === 'acknowledge') {
        requireState(client);
        verifyCustody(stage === 'supply' ? sourceFile : destination, m.target, client);
      }
      return { ...witness(match), status: 'readback' };
    }
    requireState(cmd !== 'readback', 'NO_COMMITTED_RECEIPT');
    checkMandate(m, previous, Date.now());
    requireState(!prior.some((r) => r.mandate.approval_ref === m.approval_ref), 'APPROVAL_REUSED');
    const intent = transition(m, stage);
    if (m.phase === 'deliver' || m.phase === 'acknowledge') {
      requireState(client);
      verifyCustody(m.phase === 'deliver' ? sourceFile : destination, m.target, client);
    }
    if (m.phase === 'supply' || m.phase === 'deliver') {
      requireState(!fs.existsSync(destination), 'EXISTING_CUSTODY');
    }
    if (m.phase === 'supply') requireState(!fs.existsSync(sourceFile), 'EXISTING_CUSTODY');
    const unaffected_sha256 = await unaffected(tx, m.target);
    const plan_sha256 = digest({ ...intent, unaffected_sha256, custody_sha256 });
    if (!approval) return { status: 'plan', operation_id: m.operation_id, plan_sha256 };
    requireState(approval.operation_id === m.operation_id && approval.plan_sha256 === plan_sha256, 'PLAN_REFUSED');
    if (custody_sha256) requireState(custodyBinding(settings) === custody_sha256, 'CUSTODY_DRIFT');
    createOnce(control, m.phase + '.attempt.json', approval);
    await mutate(tx, m, control, client);
    const after = await verifyProjection(tx, m.target, m.phase);
    if (m.phase === 'revoke' || m.phase === 'supply') {
      const audit = await tx.grantChangeAudit.findUnique({ where: { id: m.operation_id } });
      requireState(audit && audit.clientId === m.target.client_id && audit.sourceGitCommit === m.source_git_commit
        && audit.changeType === (m.phase === 'supply' ? 'create' : 'revoke')
        && audit.expectedGrantVersion === intent.expected_grant_version, 'GRANT_AUDIT_REFUSED');
    }
    if (m.phase === 'supply') {
      requireState(after);
      verifyCustody(sourceFile, m.target, after);
    }
    const timestamp = Date.now();
    checkMandate(m, previous, timestamp);
    const receipt: Receipt = { ...intent, plan_sha256, unaffected_sha256, custody_sha256, timestamp, disposition: 'committed' };
    await tx.authSecurityAudit.create({ data: {
      id: m.operation_id, eventType: eventPrefix + m.phase, result: 'success', timestamp: new Date(timestamp),
      requestCorrelationId: m.operation_id, details: receipt as Prisma.InputJsonObject,
    } });
    requireState(isDeepStrictEqual((await history(tx)).at(-1), receipt), 'AUDIT_WRITE_REFUSED');
    await verifyProjection(tx, m.target, m.phase);
    requireState(await unaffected(tx, m.target) === unaffected_sha256, 'NON_TARGET_DRIFT');
    if (custody_sha256) requireState(custodyBinding(settings) === custody_sha256, 'CUSTODY_DRIFT');
    publish = m.phase === 'deliver';
    return { status: 'committed', operation_id: m.operation_id, phase: m.phase, plan_sha256 };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 10000 });
  // Only the original successful delivery commit can release custody. Any
  // ambiguity requires readback or revocation. Never redisplay or regenerate.
  if (publish) {
    requireState(Date.now() < m.expires_at, 'DELIVERY_UNKNOWN');
    requireState(custodyBinding(settings) === custody_sha256, 'DELIVERY_UNKNOWN');
    fs.linkSync(sourceFile, destination);
    syncDir(recipient);
    fs.unlinkSync(sourceFile);
    syncDir(control);
  }
  return result;
}

async function main() {
  requireState(process.argv.length === 3 && process.env.DATABASE_URL, 'CONFIGURATION_REFUSED');
  const cmd = commands.parse(process.argv[2]);
  const settings = { control: process.env.OWNER_INQUIRY_CONTROL_DIR ?? '',
    recipient: process.env.OWNER_INQUIRY_PERSONAL_DIR ?? '', source: artifacts() };
  const db = new PrismaClient({ log: [] });
  try {
    const result = await execute(db, settings, cmd);
    process.stdout.write(JSON.stringify(result) + '\n');
  } finally { await db.$disconnect(); }
}
main().catch((err: unknown) => {
  // Prisma errors can contain a raw database connection or credential input.
  const reason = err instanceof InquiryRefusal ? err.message
    : err instanceof z.ZodError ? 'INVALID_RECORD' : 'UNVERIFIED_OUTCOME';
  process.stderr.write(JSON.stringify({ status: 'stopped', reason, retry: false }) + '\n');
  process.exitCode = 1;
});
