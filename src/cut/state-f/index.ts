// ENGINEERING_SUBSET / CTR-CUT-004..006. A bounded, separately installed listener.
// Importing this module neither connects to a database nor starts a service.
import { constants, randomUUID } from 'node:crypto';
import { createServer } from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { TLSSocket } from 'node:tls';
import type { Duplex } from 'node:stream';
import { install, type Control, type Installation, type IssuingKey, type Transport } from './approval.js';
import { authenticate, failure, parseRequest, Refusal, requireFact } from './protocol.js';
import { readKnownClient, type StateFDatabase, type Outcome } from './snapshot.js';

export type { AuditEvent, Challenge, Control, Installation, IssuingKey, Proof, Transport } from './approval.js';
export type { Source, StateFDatabase, Target, Outcome } from './snapshot.js';
export interface StateFOptions {
  installation: Installation;
  tls: Transport;
  keys: readonly IssuingKey[];
  control: Control;
  db: StateFDatabase;
}

export function createStateFServer(options: StateFOptions) {
  const { db } = options;
  requireFact(typeof db?.$transaction === 'function');
  const auth = install(options.installation, options.tls, options.keys, options.control);
  const server = createServer({
    ca: auth.ca.toString(), cert: auth.server.toString(), key: options.tls.key,
    minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3', requestCert: true, rejectUnauthorized: true,
    secureOptions: constants.SSL_OP_NO_TICKET, handshakeTimeout: 5000,
    headersTimeout: 5000, requestTimeout: 5000, maxHeaderSize: 16384, keepAlive: false,
  });
  let state: 'new' | 'starting' | 'active' | 'closed' = 'new';
  const sockets = new Set<Duplex>();
  const reads = new Set<Promise<void>>();
  const started = new WeakMap<TLSSocket, { start: number; deadline: number }>();
  server.maxHeadersCount = 0; // Never silently drop duplicate headers before validation.
  server.maxRequestsPerSocket = 1;
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  function sameConnection(socket: TLSSocket) {
    return state === 'active' && !socket.destroyed && socket.authorized && !socket.isSessionReused()
      && socket.localAddress === auth.address && socket.localPort === auth.port
      && socket.remoteAddress === auth.address && socket.getProtocol() === 'TLSv1.3'
      && socket.getPeerX509Certificate()?.raw.equals(auth.peer.raw)
      && socket.getX509Certificate()?.raw.equals(auth.server.raw);
  }
  server.on('secureConnection', socket => {
    if (!sameConnection(socket)) return socket.destroy();
    started.set(socket, { start: Date.now(), deadline: performance.now() + 5000 });
    socket.setTimeout(5000, () => socket.destroy());
  });
  server.on('clientError', (_error, socket) => {
    if (socket instanceof TLSSocket && started.delete(socket) && sameConnection(socket)) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nCache-Control: no-store\r\n'
        + 'Content-Type: application/json; charset=utf-8\r\n\r\n{"error":"INVALID_REQUEST"}');
    } else socket.destroy();
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const socket = req.socket;
    const time = socket instanceof TLSSocket && started.get(socket);
    if (!time || !(socket instanceof TLSSocket) || !sameConnection(socket)) {
      socket.destroy();
      return;
    }
    started.delete(socket);
    // The application deadline now owns this connection.
    socket.setTimeout(0);
    const { start, deadline } = time;
    const request = randomUUID();
    let acquired = false;
    let active = true;
    let expires = Infinity;
    let result = 'UNAVAILABLE';
    const check = (phase: 'check' | 'commit' = 'check') => {
      requireFact(active && !res.destroyed && sameConnection(socket));
      requireFact(performance.now() < deadline, 504);
      auth.attest(phase, request);
      requireFact(auth.clock() < expires, 401);
      requireFact(performance.now() < deadline, 504);
    };
    async function resolve(): Promise<Outcome> {
      const { token, target } = parseRequest(req, auth.host);
      expires = authenticate(token, auth.issuer, auth.actor, auth.clock());
      const expected = auth.bindings.get(target);
      requireFact(expected, 403);
      auth.attest('acquire', request);
      acquired = true;
      check();
      return readKnownClient(db, auth.source, auth.actor, expected, deadline, check);
    }

    // Register UNKNOWN before releasing any observation. A local flush never
    // constitutes a downstream acknowledgment. Late DB results cannot resubmit.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const interrupted = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Refusal(504)), Math.max(0, Math.ceil(deadline - performance.now())));
      res.once('close', () => reject(new Refusal(503)));
    });
    try {
      let reply: { status: number; body: unknown };
      try {
        const outcome = await Promise.race([resolve(), interrupted]);
        check();
        result = outcome.state;
        auth.record(request, start, result, 'UNKNOWN');
        check('commit');
        reply = { status: 200, body: outcome };
      } catch (error) {
        let rejection = failure(performance.now() >= deadline ? new Refusal(504) : error);
        result = rejection.body.error;
        try { auth.record(request, start, result, 'UNKNOWN'); }
        catch { rejection = failure(null); result = rejection.body.error; }
        reply = rejection;
      }
      active = false;
      clearTimeout(timer);
      if (res.destroyed || !sameConnection(socket)) return;
      // No await or application hooks between the final proof and end().
      res.writeHead(reply.status, {
        'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
        Pragma: 'no-cache', Connection: 'close',
      });
      const finished = new Promise<void>(resolve => {
        res.once('finish', resolve);
        res.once('close', resolve);
      });
      socket.setTimeout(5000, () => socket.destroy());
      res.end(JSON.stringify(reply.body));
      await finished;
    } finally {
      try {
        auth.record(request, start, result, res.writableFinished ? 'FLUSHED'
          : res.headersSent ? 'UNKNOWN' : 'DISCARDED');
      } finally {
        if (acquired) auth.attest('retire', request);
      }
    }
  }

  function dispatch(req: IncomingMessage, res: ServerResponse) {
    const task = handle(req, res).catch(() => req.socket.destroy()).then(() => { reads.delete(task); });
    reads.add(task);
  }
  server.on('request', dispatch);
  server.on('checkContinue', dispatch);
  server.on('checkExpectation', dispatch);
  const close = async () => {
    state = 'closed';
    const stopped = new Promise<void>(resolve => server.close(() => resolve()));
    for (const socket of sockets) socket.destroy();
    await stopped;
    await Promise.all([...reads]);
  };
  function listen() {
    requireFact(state === 'new');
    state = 'starting';
    try { auth.attest('prepare', randomUUID()); }
    catch { state = 'closed'; throw new Refusal(503); }
    return new Promise<void>((resolve, reject) => {
      server.on('error', () => {
        void close();
        reject(new Refusal(503));
      });
      server.listen({ host: auth.address, port: auth.port, exclusive: true }, () => {
        if (state !== 'starting') {
          void close();
          reject(new Refusal(503));
          return;
        }
        state = 'active';
        resolve();
      });
    });
  }
  return Object.freeze({ listen, close });
}
