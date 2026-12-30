import type { ErrorRequestHandler, Request, RequestHandler } from 'express';
import type { IncomingMessage } from 'node:http';
import { VerifiedDirectQuota, DirectWindows, directTokenPath } from './verified-direct-quota.js';
import { isIP } from 'node:net';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { OAuthHttpError } from '../../utils/http-error.js';

const ingress = z.object({
  generation: z.number().int().positive().safe(),
  privateHost: z.string(), publicHost: z.string().regex(/^[a-z0-9.-]+$/),
  listenAddress: z.string().ip(), listenPort: z.number().int().min(1).max(65535),
  edgeSha256: z.string().regex(/^[0-9a-f]{64}$/), expiresAt: z.number().int().positive().safe(),
  onlyIngress: z.literal(true), fixedHost: z.literal(true), singleHop: z.literal(true), loopbackOnly: z.literal(true),
}).strict();
const digest = z.string().regex(/^[0-9a-f]{64}$/).refine(s => !/^0+$/.test(s));
const privateIngress = ingress.pick({
  generation: true, privateHost: true, listenAddress: true, listenPort: true,
  expiresAt: true, loopbackOnly: true,
}).extend({
  inventorySha256: digest, closureSha256: digest, approvalSha256: digest, rollbackSha256: digest,
  exclusive: z.literal(true), noInFlight: z.literal(true), ingressStopped: z.literal(true),
  restartBlocked: z.literal(true), otherPathsExcluded: z.literal(true),
}).strict();
export type MachineIngress = z.infer<typeof ingress>;
export type PrivateMachineIngress = z.infer<typeof privateIngress>;
type Proof = MachineIngress | PrivateMachineIngress;
type Binding = { proof: Proof; current: () => Proof | undefined };
let binding: Binding | undefined;
let latest = 0;
let direct: VerifiedDirectQuota | undefined;
let serving = false;

// Process-owned selection for the reviewed single-listener installation.
// An absent or consumed first-boot marker always costs a full cold window.
export function installVerifiedDirectQuota(firstBoot: boolean) {
  if (direct || serving || latest || binding || inFlight || waiting.size || env.AUTH_TRUST_PROXY_HOPS !== 1
    || !loopback(env.AUTH_HTTP_BIND_HOST) || env.AUTH_CONTRACT_MODE !== 'v1') throw new Error('direct quota installation rejected');
  direct = new VerifiedDirectQuota(new DirectWindows(firstBoot));
}
export function verifiedDirectState() { return direct?.state(); }
// The human router precedes the machine router. Match only requests
// classified at the original mount, even for equivalent Express paths.
export function bypassHumanTokenLimiter(req: Request) {
  return !!direct && (direct.deferred(req) || rejected.has(req));
}
let lastWarning = 0;
const loopback = (ip = '') => ip === '::1' || (isIP(ip) === 4 && ip.startsWith('127.'));
function alarm() {
  if (Date.now() - lastWarning < 60000) return;
  lastWarning = Date.now();
  console.warn('machine ingress unverified; retaining source quotas');
}

// Called by the trusted installer before importing the HTTP service. No
// request parameter, forwarding header or environment switch enables this.
export function installMachineIngress(evidence: MachineIngress, current: () => MachineIngress | undefined) {
  return install(Object.freeze(ingress.parse(evidence)), current);
}

export function installPrivateMachineIngress(evidence: PrivateMachineIngress, current: () => PrivateMachineIngress | undefined) {
  return install(Object.freeze(privateIngress.parse(evidence)), current);
}

function install(proof: Proof, current: Binding['current']) {
  const host = isIP(proof.listenAddress) === 6 ? '[' + proof.listenAddress + ']' : proof.listenAddress;
  const isolated = 'exclusive' in proof;
  if (direct || binding || inFlight || waiting.size || proof.generation <= latest || typeof current !== 'function'
    || !loopback(proof.listenAddress) || proof.privateHost !== host + ':' + proof.listenPort
    || (!isolated && proof.privateHost === proof.publicHost) || proof.expiresAt <= Date.now() / 1000
    || env.AUTH_TRUST_PROXY_HOPS !== (isolated ? 0 : 1) || env.AUTH_HTTP_BIND_HOST !== proof.listenAddress
    || env.PORT !== proof.listenPort) throw new Error('unverified machine ingress');
  const entry = { proof, current };
  binding = entry;
  latest = proof.generation;
  if (currentBinding() !== entry) throw new Error('unverified machine ingress');
  return () => revoke(entry);
}

function revoke(entry: Binding) {
  if (binding !== entry) return;
  binding = undefined;
  alarm();
  for (const wake of [...waiting]) wake(true);
}

// Draining private proofs does not establish that the HTTP server is idle.
// The installer must also drain the listener before restoring another mode.
export function machineIngressState() {
  return { active: !!currentBinding(), inFlight, waiting: waiting.size };
}

export function machineIngressInstalled() { return !!binding; }
const forms = new WeakSet<IncomingMessage>();
export function inspectMachineForm(req: IncomingMessage, _res: unknown, buf: Buffer) {
  if (!binding || req.url !== '/oauth/token' || buf.length > 8192) return;
  const text = buf.toString('latin1');
  const parts = text.split('&');
  if (parts.length === 3 && parts.every(v => /^(grant_type|scope|resource)=[A-Za-z0-9_+.%~-]+$/.test(v))
    && !/%(?![0-9a-f]{2})/i.test(text)) forms.add(req);
}

function currentBinding() {
  const b = binding;
  if (!b) return;
  const p = b.proof;
  try {
    const current = ('exclusive' in p ? privateIngress : ingress).parse(b.current());
    if (Date.now() / 1000 >= p.expiresAt || binding !== b || !isDeepStrictEqual(current, p)) throw Error();
  } catch {
    revoke(b);
    return;
  }
  return b;
}

function privatePath(req: Request, b: Binding) {
  const p = b.proof;
  const socket = req.socket;
  const fields = req.rawHeaders.filter((_, i) => i % 2 === 0).map(k => k.toLowerCase());
  const one = (key: string) => fields.filter(x => x === key).length === 1;
  if (socket.localAddress !== p.listenAddress || socket.localPort !== p.listenPort
    || !loopback(socket.remoteAddress) || !one('host') || req.headers.host !== p.privateHost
    || fields.some(k => /^(forwarded$|x-forwarded-|x-real-ip$|proxy-|via$|early-data$)/.test(k))) {
    if ('exclusive' in p || req.headers.host !== p.publicHost || !one('host') || !one('x-forwarded-for')) alarm();
    return false;
  }
  return currentBinding() === b;
}

type Window = { end: number; global: number; token: number };
const usage = new Map<string, Window>();
let inFlight = 0;
const waiting = new Set<(cancel: boolean) => void>();
const maxConcurrent = 4;
const maxQueued = 4;
const maxWaitMs = 750;
type Ticket = {
  req: Request; entry: Binding; source: RequestHandler; token?: RequestHandler;
  blocked?: 'global' | 'token'; settled?: boolean;
};
const deferred = new WeakMap<Request, Ticket>();
const proofs = new WeakMap<object, Ticket>();

export function machineGlobal(source: RequestHandler): RequestHandler {
  serving = true;
  return (req, res, next) => {
    if (direct) return direct.global(source, req, res, next);
    if (!latest || req.path !== '/oauth/token') return source(req, res, next);
    const entry = currentBinding();
    // The sole public edge sets this Host and overwrites the one-hop IP.
    // A private request cannot invent an independent IP by adding a header.
    if (!entry || req.headers['x-forwarded-for'] !== undefined) {
      const names = req.rawHeaders.filter((_, i) => i % 2 === 0).map(k => k.toLowerCase());
      if (!entry || 'exclusive' in entry.proof || !loopback(req.socket.remoteAddress) || req.headers.host !== entry.proof.publicHost
        || names.filter(n => n === 'host').length !== 1 || names.filter(n => n === 'x-forwarded-for').length !== 1
        || !isIP(String(req.headers['x-forwarded-for']))) {
        delete req.headers['x-forwarded-for'];
        alarm();
      }
    }
    if (entry && req.method === 'POST' && req.originalUrl === '/oauth/token' && forms.delete(req)
      && req.body?.grant_type === 'client_credentials' && typeof req.body.resource === 'string'
      && typeof req.body.scope === 'string' && privatePath(req, entry)) {
      const names = req.rawHeaders.filter((_, i) => i % 2 === 0).map(k => k.toLowerCase());
      const basic = req.headers.authorization?.match(/^Basic ([A-Za-z0-9+/]+={0,2})$/)?.[1];
      if (basic && basic.length <= 1024 && names.filter(k => k === 'authorization').length === 1
        && names.filter(k => k === 'content-type').length === 1 && !names.includes('content-encoding')
        && /^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? '')
        && Buffer.from(basic, 'base64').toString('base64') === basic
        && /^[A-Za-z0-9_.-]{1,256}:[!-~]{1,512}$/.test(Buffer.from(basic, 'base64').toString('latin1'))) {
        const reject = () => source(req, res, err => {
          if (!err) busy.add(req);
          next(err);
        });
        const admit = () => {
          inFlight++;
          deferred.set(req, { req, entry, source });
          next();
        };
        if (inFlight < maxConcurrent) return admit();
        if (waiting.size >= maxQueued) return reject();
        // Fixed FIFO and absolute wait deadline. A late timer cannot admit
        // an expired request. Cancellation still pays both source limits.
        const until = performance.now() + maxWaitMs;
        const wake = (cancel: boolean) => {
          if (!waiting.delete(wake)) return;
          clearTimeout(timer);
          if (cancel || performance.now() >= until || res.destroyed || req.socket.destroyed
            || !privatePath(req, entry)) return reject();
          admit();
        };
        const timer = setTimeout(() => wake(true), maxWaitMs);
        waiting.add(wake);
        return;
      }
    }
    return source(req, res, next);
  };
}
// Keep the native two limiters (including their counters) on early parser
// failure. Discard the raw body/error and never dispatch a grant for it.
const rejected = new WeakMap<Request, 'cors' | 'body'>();
export const failedTokenParsing: ErrorRequestHandler = (error, req, _res, next) => {
  if (direct ? !directTokenPath(req) : req.method !== 'POST' || req.path !== '/oauth/token') return next(error);
  forms.delete(req);
  req.body = {};
  rejected.set(req, error?.message === 'CORS origin not allowed' ? 'cors' : 'body');
  next();
};

const busy = new WeakSet<Request>();
export function machineToken(token: RequestHandler): RequestHandler {
  return (req, res, next) => {
    const failure = rejected.get(req);
    if (failure) {
      return token(req, res, err => {
        if (err) return next(err);
        if (failure === 'cors') res.status(403).json({ message: 'Origin not allowed' });
        else res.status(500).json({ message: '服务器内部错误' });
      });
    }
    if (direct) return direct.token(token, req, res, next);
    const ticket = deferred.get(req);
    if (!ticket) {
      if (busy.delete(req)) return token(req, res, err => next(err ?? new OAuthHttpError(503, 'temporarily_unavailable')));
      return token(req, res, next);
    }
    ticket.token = token;
    next();
  };
}

export function bindMachineQuota(req: Request, params: object) {
  if (direct) return direct.bind(req, params);
  const ticket = deferred.get(req);
  if (ticket) {
    if (req.socket.destroyed || !privatePath(req, ticket.entry)) throw new OAuthHttpError(503, 'temporarily_unavailable');
    proofs.set(params, ticket);
  }
}

// Synchronous with the native authorization result and signature. No
// alternative authentication or signing path and no client-supplied key.
export function chargeMachine(params: { clientId: string }, authenticated: string,
  phase: 'verified' | 'sign' = 'sign') {
  if (phase === 'verified') return direct?.authenticated(params, authenticated);
  if (direct) return direct.beforeSign(params, authenticated);
  const ticket = proofs.get(params);
  if (!ticket) return;
  proofs.delete(params);
  if (!authenticated || authenticated !== params.clientId || !ticket.token || ticket.req.socket.destroyed
    || !privatePath(ticket.req, ticket.entry)) throw new Error('machine authorization changed');
  const now = Date.now();
  let window = usage.get(authenticated);
  if (!window || now >= window.end) {
    for (const [k, old] of usage) if (now >= old.end) usage.delete(k);
    window = { end: now + env.RATE_LIMIT_WINDOW_MS, global: 0, token: 0 };
    usage.set(authenticated, window);
  }
  if (++window.global > env.RATE_LIMIT_MAX_REQUESTS) ticket.blocked = 'global';
  else if (++window.token > env.RATE_LIMIT_LOGIN_MAX_FAILS) ticket.blocked = 'token';
  if (ticket.blocked) throw new Error('machine quota exhausted');
  ticket.settled = true;
}

function release(req: Request) {
  const ticket = deferred.get(req);
  if (ticket) {
    deferred.delete(req);
    inFlight--;
    while (inFlight < maxConcurrent && waiting.size) waiting.values().next().value?.(false);
  }
  return ticket;
}
export function completeMachineQuota(req: Request) {
  if (direct) return direct.complete(req);
  const ticket = deferred.get(req);
  if (ticket && !ticket.settled) throw new OAuthHttpError(503, 'temporarily_unavailable');
  release(req);
}
export const failedMachineQuota: ErrorRequestHandler = (error, req, res, next) => {
  if (direct) return direct.fail(error, req, res, next);
  const ticket = release(req);
  if (!ticket) return next(error);
  if (ticket.blocked) {
    res.status(429).json(ticket.blocked === 'global' ? { message: '请求过于频繁，请稍后再试' }
      : { error: 'invalid_client', error_description: 'Too many requests' });
    return;
  }
  ticket.source(req, res, err => {
    if (err || !ticket.token) return next(err ?? error);
    ticket.token(req, res, tokenError => next(tokenError ?? error));
  });
};
