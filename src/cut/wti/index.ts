/**
 * Closed WTI probe listener for the V1-only engineering subset. It has no
 * signing, grant, business authentication or application service dependency.
 */
import { constants } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:https';
import type { Duplex } from 'node:stream';
import { TLSSocket } from 'node:tls';
import { jwks, loopback, oauth, prepare, requireBound, type ClosedWtiAudit, type ClosedWtiConfig } from './installation.js';

export type { ClosedWtiAudit, ClosedWtiConfig, ClosedWtiInventory, ClosedWtiObservation } from './installation.js';

export type ClosedWtiStatus = Readonly<{
  kind: 'ENGINEERING_SUBSET';
  phase: 'PROBING' | 'DRAINING' | 'STOPPED' | 'UNKNOWN';
  connections: number;
  requests: number;
  rejected: number;
  denials: number;
  keyReads: number;
  inFlight: number;
  localFinishes: number;
  uncertain: number;
  sockets: number;
}>;

export type ClosedWtiHandle = Readonly<{
  port: number;
  status(): ClosedWtiStatus;
  stop(): Promise<ClosedWtiStatus>;
}>;

// No credentials, body parser, forwarding metadata or content negotiation.
// Node's normalized headers cannot establish uniqueness.
function target(request: IncomingMessage, host: string) {
  let match = 0;
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    if (request.rawHeaders[i].toLowerCase() !== 'host') continue;
    if (request.rawHeaders[i + 1] !== host) return false;
    match++;
  }
  return request.httpVersion === '1.1' && match === 1;
}

function publicRead(request: IncomingMessage) {
  const { rawHeaders } = request;
  const seen = new Set<string>();
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const key = rawHeaders[i].toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    if (key === 'content-length') {
      if (rawHeaders[i + 1] !== '0') return false;
    } else if (key === 'connection') {
      if (!/^(close|keep-alive)$/i.test(rawHeaders[i + 1])) return false;
    } else if (!/^(?:host|accept|user-agent)$/.test(key)) return false;
  }
  return true;
}

async function listen(config: ClosedWtiConfig): Promise<ClosedWtiHandle> {
  const { tls, port, host, roles, current, audit, body } = prepare(config);
  const server = createServer({
    ...tls, minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3', requestCert: true, rejectUnauthorized: true,
    secureOptions: constants.SSL_OP_NO_TICKET, ALPNProtocols: ['http/1.1'],
    handshakeTimeout: 3000, headersTimeout: 4000, requestTimeout: 5000, maxHeaderSize: 4096,
  });
  tls.key.fill(0);
  server.maxConnections = 32;
  server.maxHeadersCount = 0; // Reject duplicates even beyond Node's usual truncation point.
  server.maxRequestsPerSocket = 1;
  server.setTimeout(5000, socket => socket.destroy());
  server.on('resumeSession', (_id, callback) => callback(null, null));
  server.on('newSession', (_id, _data, callback) => callback());

  const sockets = new Set<Duplex>();
  const authenticated = new WeakSet<TLSSocket>();
  const used = new WeakSet<TLSSocket>();
  const counts = { connections: 0, requests: 0, rejected: 0, denials: 0, keyReads: 0,
    inFlight: 0, localFinishes: 0, uncertain: 0 };
  let sequence = 0;
  let accepting = false;
  let unknown = false;
  let stopped = false;
  let draining: Promise<ClosedWtiStatus> | undefined;
  let monitor: NodeJS.Timeout | undefined;
  const snapshot = (): ClosedWtiStatus => Object.freeze({
    kind: 'ENGINEERING_SUBSET', ...counts, sockets: sockets.size,
    phase: unknown ? 'UNKNOWN' : stopped ? 'STOPPED' : accepting ? 'PROBING' : 'DRAINING',
  });
  function note(event: ClosedWtiAudit['event']) {
    requireBound(audit(Object.freeze({ sequence: ++sequence, event })) === true);
  }

  // A stop is irrevocable. Await the actual socket closes, including handshakes
  // and partial requests. A local finish never proves remote receipt.
  function stop(): Promise<ClosedWtiStatus> {
    if (draining) return draining;
    accepting = false;
    clearInterval(monitor);
    const closed = new Promise<void>(resolve => server.close(error => {
      if (error) unknown = true;
      resolve();
    }));
    const pending = [...sockets].map(s => new Promise<void>(resolve => {
      s.once('close', () => resolve());
      s.destroy();
    }));
    draining = Promise.all([closed, ...pending]).then(() => {
      if (sockets.size || counts.inFlight || counts.uncertain) unknown = true;
      stopped = true;
      if (!unknown) {
        try { current(); } catch { unknown = true; }
      }
      try { note(unknown ? 'UNKNOWN' : 'STOP'); } catch { unknown = true; }
      return snapshot();
    });
    return draining;
  }

  function fault() {
    unknown = true;
    void stop();
  }

  function active() {
    if (!accepting) return false;
    try {
      current();
      return accepting;
    } catch {
      fault();
      return false;
    }
  }

  function peer(socket: TLSSocket) {
    const address = server.address();
    if (!address || typeof address === 'string' || address.address !== loopback || address.port !== port ||
        socket.localAddress !== loopback || socket.localPort !== port || socket.remoteAddress !== loopback ||
        !socket.remotePort || socket.destroyed || !socket.authorized || socket.getProtocol() !== 'TLSv1.3' ||
        socket.isSessionReused()) return;
    const identity = socket.getPeerX509Certificate();
    return identity && roles.get(identity.fingerprint256);
  }

  server.on('connection', s => {
    sockets.add(s);
    counts.connections++;
    s.once('close', () => sockets.delete(s));
    if (!active()) s.destroy();
  });
  server.prependListener('secureConnection', s => {
    if (active() && peer(s)) authenticated.add(s);
    else s.destroy();
  });
  server.on('clientError', (_error, s) => s.destroy());
  server.on('upgrade', (_request, s) => s.destroy());
  server.on('connect', (_request, s) => s.destroy());
  server.on('dropRequest', (_request, s) => s.destroy());
  server.on('checkContinue', handle);
  server.on('checkExpectation', handle);

  function handle(request: IncomingMessage, response: ServerResponse) {
    const socket = request.socket;
    if (!(socket instanceof TLSSocket) || !authenticated.has(socket) || used.has(socket) || !active()) {
      socket.destroy();
      return;
    }
    used.add(socket);
    counts.requests++;
    counts.inFlight++;
    let released = false;
    let done = false;
    function settle(finished: boolean) {
      if (done) return;
      done = true;
      counts.inFlight--;
      if (finished) counts.localFinishes++;
      else if (released) {
        counts.uncertain++;
        fault();
      }
    }
    response.once('finish', () => settle(true));
    response.once('close', () => settle(false));
    response.once('error', () => settle(false));
    try {
      const role = peer(socket);
      // Even a malformed token probe is denied before inspecting any
      // credentials, parsing a form or asking the caller to send a body.
      const valid = target(request, host);
      const deny = valid && role === 'BROKER' && request.method === 'POST' && request.url === oauth;
      const keys = valid && role === 'VERIFIER' && request.method === 'GET' && request.url === jwks && publicRead(request);
      const payload = keys ? body : deny ? '{"error":"invalid_target"}' : '';
      note(keys ? 'PUBLIC_KEYS' : deny ? 'INVALID_TARGET' : 'REJECT');
      // The audit and supervisor are synchronous. Revocation, even from
      // inside a callback, wins before any response bytes enter the socket.
      if (!role || !active() || peer(socket) !== role || response.socket !== socket || response.destroyed) {
        socket.destroy();
        return;
      }
      if (keys) counts.keyReads++;
      else if (deny) counts.denials++;
      else counts.rejected++;
      released = true;
      response.writeHead(keys ? 200 : deny ? 400 : 403, {
        'content-type': 'application/json', 'content-length': Buffer.byteLength(payload),
        'cache-control': 'no-store', pragma: 'no-cache', connection: 'close',
      });
      response.end(payload);
    } catch {
      socket.destroy();
      fault();
    }
  }
  server.on('request', handle);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host: loopback, port, exclusive: true }, () => {
      server.off('error', reject);
      server.on('error', fault);
      resolve();
    });
  });
  try {
    current();
    note('LISTEN');
    current();
    requireBound(server.listening && !draining);
    accepting = true;
    monitor = setInterval(active, 200);
    monitor.unref();
    return Object.freeze({ port, status() { active(); return snapshot(); }, stop });
  } catch {
    fault();
    await stop();
    throw new Error('WTI_CLOSED_UNAVAILABLE');
  }
}

/** Probe only. The generation cannot be opened, resumed, or used for direct issuance. */
export async function startClosedWti(config: ClosedWtiConfig): Promise<ClosedWtiHandle> {
  try {
    return await listen(config);
  } catch {
    // Configuration, TLS and custody errors can contain sensitive supplier material.
    throw new Error('WTI_CLOSED_UNAVAILABLE');
  }
}
