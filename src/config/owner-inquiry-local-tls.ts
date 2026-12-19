import { createPrivateKey, X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import https from 'node:https';
import type { Duplex } from 'node:stream';
import path from 'node:path';
import type { Express, RequestHandler } from 'express';
import { requireState, resource, scope } from '../lib/oauth/v1/owner-inquiry.js';

const option = '--owner-inquiry-local-tls-dir';
const host = '127.0.0.1';
const port = 14431;
const body = Buffer.from(new URLSearchParams({ grant_type: 'client_credentials', resource, scope }).toString());

function identity(stat: fs.BigIntStats) {
  return [stat.dev, stat.ino, stat.ctimeNs, stat.birthtimeNs].join(':');
}

function loadIdentity(dir: string) {
  const uid = BigInt(process.getuid!());
  requireState(path.isAbsolute(dir) && fs.realpathSync(dir) === dir);
  for (let p = dir; ; p = path.dirname(p)) {
    requireState(!fs.existsSync(path.join(p, '.git')));
    if (path.dirname(p) === p) break;
  }
  const directory = fs.lstatSync(dir, { bigint: true });
  requireState(directory.isDirectory() && directory.uid === uid && (directory.mode & 0o7777n) === 0o700n);
  function read(name: string) {
    const file = path.join(dir, name);
    const before = fs.lstatSync(file, { bigint: true });
    requireState(before.isFile());
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    const fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    try {
      const stat = fs.fstatSync(fd, { bigint: true });
      requireState(stat.isFile() && identity(before) === identity(stat) && stat.nlink === 1n
        && stat.uid === uid && (stat.mode & 0o7777n) === 0o600n && stat.size > 0n && stat.size <= 16384n);
      const bytes = fs.readFileSync(fd);
      requireState(BigInt(bytes.length) === stat.size && identity(stat) === identity(fs.fstatSync(fd, { bigint: true })));
      return bytes;
    } finally { fs.closeSync(fd); }
  }
  function cert(name: string) {
    const pem = read(name);
    const value = new X509Certificate(pem);
    requireState(value.toString().trim() === pem.toString('utf8').replaceAll('\r\n', '\n').trim());
    return value;
  }

  const ca = cert('issuer-ca.pem');
  const leaf = cert('server-cert.pem');
  const lifetime = leaf.validToDate.getTime() - leaf.validFromDate.getTime();
  const validFrom = Math.max(leaf.validFromDate.getTime(), ca.validFromDate.getTime());
  const validTo = Math.min(leaf.validToDate.getTime(), ca.validToDate.getTime());
  requireState(ca.ca && ca.checkIssued(ca) && ca.verify(ca.publicKey)
    && !leaf.ca && leaf.checkIssued(ca) && leaf.verify(ca.publicKey)
    && leaf.subjectAltName === 'IP Address:127.0.0.1' && leaf.keyUsage?.includes('1.3.6.1.5.5.7.3.1')
    && lifetime > 0 && lifetime <= 86400000 && Date.now() >= validFrom && Date.now() < validTo);
  const key = read('server-key.pem');
  requireState(/^-----BEGIN ((?:RSA |EC )?PRIVATE KEY)-----\r?\n[A-Za-z0-9+/=\r\n]+-----END \1-----\s*$/.test(key.toString('utf8'))
    && leaf.checkPrivateKey(createPrivateKey(key)));
  requireState(fs.realpathSync(dir) === dir && identity(directory) === identity(fs.lstatSync(dir, { bigint: true })));
  return { key, cert: leaf.toString(), validFrom, validTo };
}

function allowed(req: IncomingMessage) {
  if (req.socket.remoteAddress !== host || req.socket.localAddress !== host
    || req.headers.host !== host + ':' + port || req.httpVersion !== '1.1') return false;
  const headers = new Set(['host', 'accept', 'connection']);
  if (req.method === 'POST' && req.url === '/oauth/token') {
    headers.add('content-length').add('content-type').add('authorization');
    if (req.headers['content-type'] !== 'application/x-www-form-urlencoded'
      || req.headers['content-length'] !== String(body.length)
      || !req.headers.authorization?.startsWith('Basic ')) return false;
  } else if (req.method !== 'GET' || req.url !== '/.well-known/jwks.json') return false;
  // Use the raw pairs so merged, discarded or repeated headers cannot hide a second value.
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    if (!headers.delete(req.rawHeaders[i].toLowerCase())) return false;
  }
  return true;
}

function refuse(res: ServerResponse) {
  res.writeHead(400, { 'Cache-Control': 'no-store', Pragma: 'no-cache', Connection: 'close',
    'Content-Type': 'application/json' });
  res.end('{"error":"invalid_request"}');
}

// CTR-ILT-001. Channel selection is irreversible for this process, including
// when construction, bind or subsequent private service fails.
export function ownerInquiryChannel(argv: string[], contractMode: string) {
  const flags = argv.filter((arg) => arg.startsWith(option));
  if (!flags.length) return;
  const local = new WeakSet<IncomingMessage>();
  const exactForm = new WeakSet<IncomingMessage>();
  const fence: RequestHandler = (req, res, next) => {
    if (local.has(req)) {
      if (!exactForm.has(req)) return refuse(res);
    } else if (req.body?.grant_type === 'client_credentials' && req.body?.resource === resource) {
      return refuse(res);
    }
    next();
  };
  function verify(req: IncomingMessage, _res: ServerResponse, data: Buffer) {
    if (local.has(req) && data.equals(body)) exactForm.add(req);
  }

  function start(app: Express) {
    try {
      requireState(contractMode === 'v1' && flags.length === 1 && flags[0] === option);
      const { key, cert, validFrom, validTo } = loadIdentity(argv[argv.indexOf(option) + 1]);
      const sockets = new Set<Duplex>();
      let closed = false;
      const server = https.createServer({
        key, cert, minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3', maxHeaderSize: 4096,
      }, (req, res) => {
        if (closed || Date.now() < validFrom || Date.now() >= validTo) return stop();
        if (!allowed(req)) return refuse(res);
        local.add(req);
        app(req, res);
      });
      // Bound aggregate header bytes above, never silently truncate the field list.
      server.maxHeadersCount = 0;
      server.on('connection', (socket) => {
        sockets.add(socket);
        socket.once('close', () => sockets.delete(socket));
      });
      const timer = setTimeout(stop, validTo - Date.now()).unref();
      function stop() {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        server.close();
        for (const socket of sockets) socket.destroy();
        console.warn('[owner-inquiry-tls] closed');
      }
      server.on('error', stop);
      server.listen(port, host, () => console.log('[owner-inquiry-tls] listening'));
    } catch {
      console.warn('[owner-inquiry-tls] unavailable');
    }
  }

  return { fence, verify, start, isLocal: (req: IncomingMessage) => local.has(req) };
}
