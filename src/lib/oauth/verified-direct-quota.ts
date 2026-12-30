import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import { isIP } from 'node:net';
import { OAuthHttpError } from '../../utils/http-error.js';
import { AUTH_PUBLIC_ORIGIN } from './v1/browser-login.js';

const interval = 900_000;
const unavailable = () => new OAuthHttpError(503, 'temporarily_unavailable');
type Row = { hits: number[]; pending: number };
type Ticket = {
  req: Request; source: RequestHandler; token: RequestHandler;
  row?: Row; params?: object; verified?: string; issued?: true; blocked?: true;
};

// Monotonic, rolling counts. Only active verifications hold reservations.
// Bounded maps refuse new keys rather than evicting live limits.
export class DirectWindows {
  private readonly failures = new Map<string, Row>();
  private readonly clients = new Map<string, Row>();
  private last = 0;
  private readonly openAfter: number;
  private nextSweep = 0;
  constructor(first: boolean, private readonly clock = () => performance.now()) {
    this.openAfter = this.time() + (first === true ? 0 : interval);
  }
  private time() {
    const t = this.clock();
    if (!Number.isFinite(t) || t < this.last) {
      this.last = Infinity;
      throw unavailable();
    }
    return this.last = t;
  }
  ready() { return this.time() >= this.openAfter; }
  private row(map: Map<string, Row>, key: string, now: number) {
    if (now >= this.nextSweep) {
      for (const store of [this.failures, this.clients]) {
        for (const [id, item] of store) {
          if (!item.pending && (!item.hits.length || item.hits[item.hits.length - 1] <= now - interval)) store.delete(id);
        }
      }
      this.nextSweep = now + 10_000;
    }
    let item = map.get(key);
    if (!item) {
      if (map.size >= 8192 || !key) throw unavailable();
      item = { pending: 0, hits: [] };
      map.set(key, item);
    }
    while (item.hits.length && item.hits[0] <= now - interval) item.hits.shift();
    return item;
  }
  reserve(ip: string) {
    if (!this.ready()) throw unavailable();
    const row = this.row(this.failures, ip, this.time());
    if (row.hits.length + row.pending >= 5) return;
    row.pending++;
    return row;
  }
  finish(row: Row, verified?: string) {
    if (!row.pending) throw unavailable();
    row.pending--;
    const now = this.time();
    if (verified === undefined) {
      row.hits.push(now);
      return false;
    }
    const item = this.row(this.clients, verified, now);
    if (item.hits.length >= 1500) return false;
    item.hits.push(now);
    return true;
  }
}

const publicHost = new URL(AUTH_PUBLIC_ORIGIN).host;
const one = (req: Request, name: string) => req.rawHeaders.filter((k, i) => !(i % 2) && k.toLowerCase() === name).length === 1;
let warning = -Infinity;
function sourceIp(req: Request) {
  // Keep the configured public edge attribution. Neither this nor any
  // other request header can select or credit a machine client.
  const ip = req.headers['x-forwarded-for'];
  const peer = req.socket.remoteAddress;
  if (peer && (peer === '::1' || (isIP(peer) === 4 && peer.startsWith('127.')))) {
    if (ip === undefined && req.headers.host !== publicHost) return 'local';
    if (typeof ip === 'string' && isIP(ip) && ip === req.ip && one(req, 'x-forwarded-for')
      && one(req, 'host') && req.headers.host === publicHost && one(req, 'x-forwarded-proto')
      && req.headers['x-forwarded-proto'] === 'https' && !req.headers.forwarded && !req.headers['x-real-ip']) {
      return ipKeyGenerator(ip);
    }
  }
  if (performance.now() - warning >= 60000) {
    warning = performance.now();
    console.warn('Direct grant source degraded; retaining a single failure budget');
  }
  // Do not let an ambiguous forwarding header create another local bucket.
  delete req.headers['x-forwarded-for'];
  return 'local';
}

export function directTokenPath(req: Request) {
  return req.method === 'POST' && /^\/oauth\/token\/?$/i.test(req.path);
}

function candidate(req: Request) {
  const grant = req.body?.grant_type;
  return directTokenPath(req)
    && (grant === 'client_credentials' || (Array.isArray(grant) && grant.includes('client_credentials')));
}

function reject(res: Response) {
  res.set({ 'Cache-Control': 'no-store', 'Pragma': 'no-cache' });
  res.status(429).json({ error: 'invalid_client', error_description: 'Too many requests' });
}

function uniqueCredential(req: Request) {
  const value = req.headers.authorization?.match(/^Basic[ \t]+([A-Za-z0-9+/]+={0,2})$/i)?.[1];
  return !!value && value.length <= 1024 && one(req, 'authorization') && one(req, 'content-type')
    && Buffer.from(value, 'base64').toString('base64') === value
    && !Object.hasOwn(req.body, 'client_id') && !Object.hasOwn(req.body, 'client_secret');
}

export class VerifiedDirectQuota {
  private readonly globals = new WeakMap<Request, RequestHandler>();
  private readonly active = new WeakMap<Request, Ticket>();
  private readonly bound = new WeakMap<object, Ticket>();
  private running = 0;
  private readonly waiting = new Set<() => void>();
  constructor(private readonly windows: DirectWindows) {}
  state() {
    return { ready: this.windows.ready(), inFlight: this.running, waiting: this.waiting.size };
  }
  deferred(req: Request) { return this.globals.has(req); }
  global(source: RequestHandler, req: Request, res: Response, next: NextFunction) {
    if (directTokenPath(req)) res.set({ 'Cache-Control': 'no-store', 'Pragma': 'no-cache' });
    if (!candidate(req)) return source(req, res, next);
    this.globals.set(req, source);
    next();
  }

  token(token: RequestHandler, req: Request, res: Response, next: NextFunction) {
    const source = this.globals.get(req);
    if (!source) return token(req, res, next);
    this.globals.delete(req);
    const ip = sourceIp(req);
    const deadline = performance.now() + 750;
    const enter = (expired = false) => {
      try {
        const row = this.windows.reserve(ip);
        if (!row) return reject(res);
        if (expired || req.socket.destroyed || performance.now() >= deadline || this.running >= 4) {
          this.windows.finish(row);
          return source(req, res, err => err ? next(err) : token(req, res, e => next(e ?? unavailable())));
        }
        this.running++;
        this.active.set(req, { req, token, source, row });
        next();
      } catch (err) { next(err); }
    };
    if (this.running < 4) return enter();
    if (this.waiting.size >= 4) return enter(true);
    const wake = () => {
      if (!this.waiting.delete(wake)) return;
      clearTimeout(timer);
      enter();
    };
    const timer = setTimeout(wake, 750);
    this.waiting.add(wake);
  }

  bind(req: Request, params: object) {
    const t = this.active.get(req);
    if (!t?.row || t.params || this.bound.has(params) || req.socket.destroyed) throw unavailable();
    if (!uniqueCredential(req)) throw new OAuthHttpError(401, 'invalid_client');
    t.params = params;
    this.bound.set(params, t);
  }
  // Only the native verifier calls this, immediately after the password
  // check. An authenticated permission denial must not poison the IP.
  authenticated(params: { clientId: string }, id: string) {
    const t = this.bound.get(params);
    if (!t?.row || !id || id !== params.clientId || t.params !== params) throw unavailable();
    const row = t.row;
    t.row = undefined;
    t.verified = id;
    if (!this.windows.finish(row, id)) {
      t.blocked = true;
      throw unavailable();
    }
    if (t.req.socket.destroyed) throw unavailable();
  }
  beforeSign(params: { clientId: string }, id: string) {
    const t = this.bound.get(params);
    if (!t || t.verified !== id || !id || t.params !== params || t.blocked || t.issued || t.row
      || id !== params.clientId || t.req.socket.destroyed || !this.windows.ready()) throw unavailable();
    t.issued = true;
  }

  private release(t: Ticket) {
    this.active.delete(t.req);
    if (t.params) this.bound.delete(t.params);
    this.running--;
    while (this.running < 4 && this.waiting.size) this.waiting.values().next().value?.();
  }
  complete(req: Request) {
    const t = this.active.get(req);
    if (!t?.issued) throw unavailable();
    this.release(t);
  }
  fail(error: unknown, req: Request, res: Response, next: NextFunction) {
    const t = this.active.get(req);
    if (!t) return next(error);
    try {
      if (t.row) this.windows.finish(t.row);
    } finally { this.release(t); }
    if (t.blocked) return reject(res);
    if (t.verified) return next(error);
    t.source(req, res, err => err ? next(err) : t.token(req, res, tokenError => next(tokenError ?? error)));
  }
}
