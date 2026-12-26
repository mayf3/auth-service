import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { once } from 'node:events';
import { fork } from 'node:child_process';
import { createPublicKey } from 'node:crypto';
import express, { type ErrorRequestHandler } from 'express';
import { localhost, type Lab } from './trace-lab.js';
import { requireTrace } from '../../src/lib/oauth/v1/trace-fence.js';
import { bindTraceTestChannel, verifyTraceForm } from '../../src/lib/oauth/v1/trace-channel.js';
import { OAuthHttpError } from '../../src/utils/http-error.js';

function tls(root: string, name: string, app: express.Application) {
  const server = https.createServer({
    minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3', handshakeTimeout: 4000,
    key: fs.readFileSync(path.join(root, name + '.key')),
    cert: fs.readFileSync(path.join(root, name + '.pem')),
  }, app);
  server.requestTimeout = 8000;
  server.headersTimeout = 6000;
  server.keepAliveTimeout = 2000;
  return server;
}

async function listen(server: https.Server) {
  server.listen(0, localhost);
  await once(server, 'listening');
  const socket = server.address();
  requireTrace(socket && typeof socket !== 'string' && socket.address === localhost
    && socket.port !== 4001 && socket.port !== 14431);
  return 'https://' + localhost + ':' + socket.port;
}

export async function startIssuer(test: Lab, resolver = false) {
  const { prisma } = await import('../../src/lib/prisma.js');
  await test.identity(prisma, 'wti_reader');
  const { initializeV1TokenIssuer } = await import('../../src/lib/oauth/v1/signer.js');
  initializeV1TokenIssuer();
  const { oauthRouter } = await import('../../src/routes/oauth.js');
  const { wellKnownRouter } = await import('../../src/routes/well-known.js');
  fs.unlinkSync(test.file('issuer.key'));
  let open = true;
  let active = 0;
  let oauthCount = 0;
  let jwksCount = 0;
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store').set('Pragma', 'no-cache');
    if (!open || req.headers.host !== localhost + ':' + req.socket.localPort) return void res.status(403).json({ error: 'invalid_target' });
    if (req.method === 'GET' && req.originalUrl === '/.well-known/jwks.json') jwksCount++;
    else if (req.method === 'POST' && req.originalUrl === '/oauth/token') oauthCount++;
    else return void res.status(404).json({ error: 'invalid_request' });
    active++;
    res.once('close', () => active--);
    next();
  });
  app.use('/.well-known', wellKnownRouter);
  app.use('/oauth', express.urlencoded({ extended: false, verify: verifyTraceForm,
    inflate: false, limit: '4kb', parameterLimit: 3 }), (req, res, next) => {
    const resource = req.body?.resource;
    if (req.body?.grant_type !== 'client_credentials'
      || !(['workflow-trace', 'svc-workflow', 'svc-forum', 'identity-directory', 'agent-directory'].includes(resource)
        || (resolver && resource === 'agent-principal-resolution'))) {
      return void res.status(400).json({ error: 'invalid_target' });
    }
    next();
  }, oauthRouter);
  const error: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof OAuthHttpError) res.status(err.status).json({ error: err.message });
    else res.status(400).json({ error: 'invalid_request' });
  };
  app.use(error);
  const server = tls(test.root, 'auth', app);
  bindTraceTestChannel(server, () => open);
  const origin = await listen(server);
  const drain = async () => {
    if (open) {
      open = false;
      await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
      await new Promise(resolve => setImmediate(resolve));
    }
    requireTrace(!server.listening && active === 0);
    return { oauthCount, jwksCount, lastIatUpperBound: Math.ceil(Date.now() / 1000) };
  };
  return { origin, drain, isStopped: () => !open && !server.listening && active === 0,
    close: async () => { await drain(); await prisma.$disconnect(); } };
}

export async function startDirectory(test: Lab, publicKey: string, kid: string, resolver = false) {
  const child = fork(path.resolve('tests/isolated/trace-directory.ts'), [], {
    env: { ...test.home, AUTH_CONTRACT_MODE: 'v1', NODE_ENV: 'test', JWT_ISSUER: 'auth-service',
      DATABASE_URL: test.readerUrl },
    execArgv: ['--import', 'tsx'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      if (child.connected) child.disconnect();
      await exited;
    }
  };
  try {
    child.send({ root: test.root, publicKey, kid, resolver });
    const [origin] = await Promise.race([once(child, 'message'), once(child, 'exit')]);
    requireTrace(typeof origin === 'string' && /^https:\/\/127\.0\.0\.1:\d+$/.test(origin));
    return { origin, close, pid: child.pid! };
  } catch (error) { await close(); throw error; }
}

export async function directory(root: string, publicKey: string, kid: string, resolver = false) {
  requireTrace(process.connected && process.env.NODE_ENV === 'test' && process.env.HOME === root
    && root === fs.realpathSync(root) && path.basename(root).startsWith('auth-wti-')
    && new URL(process.env.DATABASE_URL!).searchParams.get('host') === root
    && !process.env.JWT_PRIVATE_KEY_FILE && !fs.existsSync('.env'));
  const { prisma } = await import('../../src/lib/prisma.js');
  const [state] = await prisma.$queryRaw<any[]>`SELECT current_user::text AS role,
    current_setting('transaction_read_only') AS mode, inet_server_addr()::text AS host`;
  requireTrace(state.role === 'wti_reader' && state.mode === 'on' && state.host === null);
  const { createWorkflowAdmissionRouter } = await import('../../src/routes/workflow-admission.js');
  const { isolatedDirectoryVerifier } = await import('../../src/middleware/v1-workflow-admission-auth.js');
  const keys = new Map([[kid, { publicKey: createPublicKey(publicKey) }]]);
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store').set('Pragma', 'no-cache');
    const admitted = /^\/api\/v1\/directory\/principals\/[^/]+\/agent$/.test(req.path)
      || (resolver && /^\/api\/v1\/agent-principals\/[^/]+\/agent$/.test(req.path));
    if (req.headers.host !== localhost + ':' + req.socket.localPort || req.method !== 'GET'
      || !admitted) return void res.sendStatus(404);
    next();
  });
  app.use('/api', createWorkflowAdmissionRouter({ authenticate: isolatedDirectoryVerifier(keys) }));
  if (resolver) {
    const { createAgentPrincipalRouter } = await import('../../src/routes/agent-principals.js');
    const { isolatedAgentPrincipalVerifier } = await import('../../src/middleware/v1-agent-principal-auth.js');
    const { resolveAgentPrincipalById } = await import('../../src/lib/oauth/v1/agent-principal-resolution.js');
    app.use('/api', createAgentPrincipalRouter({
      auth: isolatedAgentPrincipalVerifier(keys), resolve: resolveAgentPrincipalById,
    }));
  }
  const server = tls(root, 'directory', app);
  const origin = await listen(server);
  process.once('disconnect', () => {
    server.closeAllConnections();
    server.close(() => { void prisma.$disconnect().then(() => process.exit(0)); });
  });
  process.send!(origin);
}
