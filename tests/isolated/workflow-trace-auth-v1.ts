// Controlled parent only. fd 3 is single-use custody. fd 4 contains non-secret
// control replies. No readiness URLs, credentials or exception bodies to logs.
import { execFileSync } from 'node:child_process';
import { createPublicKey, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import { initializeAuthContract } from '../../src/lib/oauth/v1/contract.js';
import {
  canonical, challenge, digest, label, requireTrace, stamp, trace, uuid,
} from '../../src/lib/oauth/v1/trace-fence.js';
import { planTraceChange, type Deployment, type TracePlan } from '../../src/lib/oauth/v1/trace-migration.js';
import { lab } from './trace-lab.js';
import { auditMigration, change, persist, provision } from './trace-provision.js';
import { startDirectory, startIssuer } from './trace-listeners.js';

const start = z.object({
  op: z.literal('start'), tenantId: label, environmentId: label,
  resolver: z.literal(true).optional(),
  signerKeyId: label, publicKey: z.string().max(256).startsWith('-----BEGIN PUBLIC KEY-----'),
}).strict();
const closed = z.object({
  tenantId: label, environmentId: label, changeId: uuid, closedEpoch: uuid, closedAt: stamp,
  processes: z.array(z.object({
    role: label, pid: z.number().int().positive(), isolated: z.literal(true), inFlight: z.literal(0),
  }).strict()).min(1).max(256),
}).strict();

function privatePipe(fd: number) {
  const state = fs.fstatSync(fd);
  return state.isFIFO() || state.isSocket();
}

function send(fd: 3 | 4, data: object) {
  const bytes = Buffer.from(JSON.stringify(data) + '\n');
  try { requireTrace(fs.writeSync(fd, bytes) === bytes.length); }
  finally { bytes.fill(0); }
}

const git = (...args: string[]) => execFileSync('git', ['--no-optional-locks', ...args],
  { stdio: 'pipe', encoding: 'utf8' }).trim();

async function run() {
  requireTrace(process.argv.length === 2 && [0, 3, 4].every(privatePipe)
    && !fs.existsSync('.env') && !process.env.DATABASE_URL
    && !Object.keys(process.env).some(k => /^(PG[A-Z]|JWT_|AUTH_|OWNER_INQUIRY_|WORKFLOW_)/.test(k)));
  const parent = process.ppid;
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const iterator = lines[Symbol.asyncIterator]();
  const receive = async () => {
    const next = await iterator.next();
    requireTrace(!next.done && next.value.length < 65536 && process.ppid === parent);
    const msg = JSON.parse(next.value);
    // One JSON line. Reject alternate serialization, duplicate and trailing keys.
    requireTrace(JSON.stringify(msg) === next.value);
    return msg;
  };
  const parameters = start.parse(await receive());
  const key = createPublicKey(parameters.publicKey);
  requireTrace(key.asymmetricKeyType === 'ed25519');
  const source = git('rev-parse', 'HEAD');
  requireTrace(!git('status', '--porcelain') && git('ls-files', 'tests/isolated/workflow-trace-auth-v1.ts'));
  const test = lab();
  let issuer: Awaited<ReturnType<typeof startIssuer>> | undefined;
  let directory: Awaited<ReturnType<typeof startDirectory>> | undefined;
  let stopped = false;
  let phase = 'starting';
  const shutdown = async () => {
    if (stopped) return;
    stopped = true;
    try { await issuer?.close(); }
    finally {
      try { await directory?.close(); } finally { await test.close(); }
    }
  };
  const interrupt = () => { process.stdin.destroy(); lines.close(); };
  process.once('SIGTERM', interrupt);
  process.once('SIGINT', interrupt);
  try {
    const database = await test.setup();
    const keys = test.credentials();
    const env: Deployment = {
      tenantId: parameters.tenantId, environmentId: parameters.environmentId,
      database, source, identify: tx => test.identity(tx, 'wti_writer'),
    };
    Object.assign(process.env, {
      AUTH_CONTRACT_MODE: 'v1', NODE_ENV: 'test', DATABASE_URL: test.readerUrl,
      JWT_SECRET: randomBytes(32).toString('hex'), JWT_ISSUER: 'auth-service', JWT_KID: keys.kid,
      JWT_PRIVATE_KEY_FILE: test.file('issuer.key'), RATE_LIMIT_LOGIN_MAX_FAILS: '240',
    });
    const identity = initializeAuthContract('v1');
    requireTrace(identity.contractVersion === '1.18.0');
    const clients = await provision(test, env, () => phase === 'starting' && !issuer && !directory, parameters.resolver);
    phase = 'listening';
    issuer = await startIssuer(test, parameters.resolver);
    directory = await startDirectory(test, keys.publicKey, keys.kid, parameters.resolver);
    const { origin } = issuer;
    const caFile = test.file('ca.pem');
    requireTrace(process.ppid === parent && !process.stdin.destroyed && !git('status', '--porcelain')
      && source === git('rev-parse', 'HEAD'));
    send(3, { origin, caFile, directoryOrigin: directory.origin, jwksUrl: origin + '/.well-known/jwks.json',
      issuer: 'auth-service', clients });
    fs.closeSync(3);
    send(4, { event: 'ready', pid: process.pid, directoryPid: directory.pid,
      source, runtimeDigest: identity.runtimeDigest, database, caFingerprint: digest(fs.readFileSync(caFile, 'utf8')) });
    let plan: TracePlan | undefined;
    let localState: ReturnType<typeof persist> | undefined;
    for (;;) {
      const message = await receive();
      if (canonical(message) === '{"op":"stop"}') break;
      if (phase === 'listening' && canonical(message) === '{"op":"revoke"}') {
        phase = 'closing';
        const drain = await issuer.drain();
        const request = change(env, 'REVOKE', clients.reader.clientId, []);
        localState = persist(test.root, 'stopped', { pid: process.pid, ...drain, changeId: request.changeId });
        plan = await planTraceChange(test.node, env, request);
        requireTrace(plan.before && plan.target);
        phase = 'fenced';
        send(4, { event: 'fence', plan, body: challenge(plan), ...drain });
        continue;
      }
      requireTrace(phase === 'fenced' && plan && localState && issuer.isStopped()
        && Object.keys(message).sort().join() === 'closure,fence,op' && message.op === 'commit');
      const closure = closed.parse(message.closure);
      requireTrace(closure.tenantId === env.tenantId && closure.environmentId === env.environmentId
        && closure.changeId === plan.changeId && Number(closure.closedAt) <= Date.now());
      const stoppedAt = localState;
      const actual = persist(test.root, closure.closedEpoch + '.closed', closure);
      const check = (epoch: string) => {
        requireTrace(phase === 'fenced' && issuer?.isStopped() && !process.stdin.destroyed
          && process.ppid === parent && stoppedAt().changeId === plan?.changeId && epoch === closure.closedEpoch);
        return { record: actual(), closedAt: closure.closedAt };
      };
      requireTrace(JSON.stringify(message.fence) === canonical(message.fence));
      const result = await auditMigration(test, env, plan, {
        planDigest: digest(plan), fence: canonical(message.fence),
        trust: { signerKeyId: parameters.signerKeyId, publicKey: key, currentClosure: check },
      });
      check(closure.closedEpoch);
      const { authorizeV1DirectToken } = await import('../../src/lib/oauth/v1/direct.js');
      const { V1OAuthError } = await import('../../src/lib/oauth/v1/errors.js');
      const denied = await authorizeV1DirectToken({
        clientId: clients.reader.clientId, clientSecret: clients.reader.secret,
        resource: trace, scope: 'trace.inspect',
      }).then(() => false, error => error instanceof V1OAuthError && error.category === 'machine_grant_missing');
      requireTrace(denied && await test.verifier.machineAccessGrant.count({ where: { audienceId: trace } }) === 1);
      phase = 'revoked';
      send(4, { event: 'revoked', changeId: plan.changeId, readback: true, issuerStopped: true,
        directDenied: denied, auditId: result.auditId });
    }
  } finally {
    lines.close();
    await shutdown();
  }
  send(4, { event: 'stopped', clean: true });
}

run().then(() => process.exit(0), error => {
  // Only local source positions. Raw exceptions may contain Prisma data or credential requests.
  const where = String(error?.stack ?? '').split('\n')
    .map(line => line.match(/\b(trace-[a-z-]+|workflow-trace-auth-v1)\.ts:\d+/)?.[0]).filter(Boolean).slice(0, 3);
  try { if (privatePipe(4)) send(4, { event: 'refused', where }); } catch {}
  process.exit(1);
});
