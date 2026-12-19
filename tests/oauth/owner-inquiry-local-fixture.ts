import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import type { TestContext } from 'node:test';

export const flag = '--owner-inquiry-local-tls-dir';
export const host = '127.0.0.1';
export const authority = host + ':14431';
export const origin = 'https://' + authority;

export function makePKI(root: string) {
  const dir = path.join(root, 'auth-tls');
  const file = (name: string) => path.join(dir, name);
  fs.mkdirSync(dir, { mode: 0o700 });
  const run = (...args: string[]) => execFileSync('openssl', args, {
    cwd: root, stdio: 'ignore', env: { PATH: process.env.PATH, HOME: root, OPENSSL_CONF: '/dev/null' },
  });
  const read = (name: string) => fs.readFileSync(path.join(root, name));
  const write = (name: string, bytes: Buffer) => fs.writeFileSync(file(name), bytes, { mode: 0o600 });
  fs.writeFileSync(path.join(root, 'fixture.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n[ca]\n'
    + 'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n');
  function ca(name: string) {
    run('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=fixture-' + name, '-days', '2',
      '-config', 'fixture.cnf', '-extensions', 'ca', '-keyout', name + '.key', '-out', name + '.pem');
    return read(name + '.pem');
  }
  const rootCA = ca('root');
  write('issuer-ca.pem', rootCA);
  run('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=synthetic',
    '-config', 'fixture.cnf', '-keyout', 'leaf.key', '-out', 'leaf.csr');
  write('server-key.pem', read('leaf.key'));
  let serial = 0;
  function leaf({ san = 'IP:127.0.0.1', purpose = 'serverAuth', days = 1 } = {}) {
    fs.writeFileSync(path.join(root, 'leaf.cnf'), 'basicConstraints=critical,CA:FALSE\nsubjectAltName=' + san
      + '\nextendedKeyUsage=' + purpose + '\n');
    run('x509', '-req', '-in', 'leaf.csr', '-CA', 'root.pem', '-CAkey', 'root.key', '-set_serial',
      String(++serial), '-days', String(days), '-extfile', 'leaf.cnf', '-out', 'leaf.pem');
    write('server-cert.pem', read('leaf.pem'));
  }
  leaf();
  return { rootCA, dir, file, write, read, ca, leaf };
}

// Preserve the production bind assertion. Never bind or call the deployment port.
export function privateBind(t: TestContext, replacement = 0) {
  let server: https.Server | undefined;
  const listen = https.Server.prototype.listen;
  const mock = t.mock.method(https.Server.prototype, 'listen', function (this: https.Server, ...args: any[]) {
    assert.equal(args[0], 14431);
    assert.equal(args[1], host);
    assert.ok(replacement !== 14431 && !server);
    server = this;
    return Reflect.apply(listen, this, [replacement, ...args.slice(1)]);
  });
  return { mock, server: () => server };
}

// Exercise the actual composition in server.ts alongside the disposable DB.
export async function startPair(t: TestContext, root: string) {
  const { default: http } = await import('node:http');
  const once = (await import('node:events')).default.once;
  const tls = makePKI(root);
  const bound = privateBind(t);
  const original = http.Server.prototype.listen;
  let business!: import('node:http').Server;
  const businessBind = t.mock.method(http.Server.prototype, 'listen', function (this: import('node:http').Server, ...args: any[]) {
    assert.equal(args[1], host);
    assert.equal(args[0], 0);
    business = this;
    return Reflect.apply(original, this, args);
  });
  t.after(() => {
    for (const s of [business, bound.server()]) {
      s?.closeAllConnections();
      s?.close();
    }
  });
  const startup = process.argv;
  try {
    process.argv = [...startup.slice(0, 2), flag, tls.dir];
    await import('../../src/server.js');
    if (!business.listening) await once(business, 'listening');
    const listener = bound.server();
    assert.ok(listener);
    if (!listener.listening) await once(listener, 'listening');
  } finally {
    process.argv = startup;
    businessBind.mock.restore();
    bound.mock.mock.restore();
  }
  const portOf = (s: import('node:net').Server) => {
    const address = s.address();
    assert.ok(address && typeof address !== 'string' && address.address === host && address.port !== 14431);
    return address.port;
  };
  const businessPort = portOf(business);
  const port = portOf(bound.server()!);
  const request = https.request;
  const direct = (options: https.RequestOptions, body?: string) => new Promise<{
    status: number; headers: import('node:http').IncomingHttpHeaders; json: any;
  }>((resolve, reject) => {
    const req = request({ ...options, host, port, agent: false, ca: tls.rootCA,
      headers: { Host: authority, ...options.headers }, signal: AbortSignal.timeout(5000) }, (res) => {
      let text = '';
      res.on('data', (buf) => { text += buf; });
      res.on('error', reject);
      res.on('end', () => {
        try { resolve({ status: res.statusCode!, headers: res.headers, json: text ? JSON.parse(text) : null }); }
        catch { reject(new Error('unexpected response format')); }
      });
    });
    req.on('error', reject);
    req.end(body);
  });
  const ordinary = (url: string, init?: RequestInit) => fetch('http://' + host + ':' + businessPort + url, init);
  const token = '/oauth/token';
  const keys = '/.well-known/jwks.json';
  async function pairCore(core: string, subject: string, client: string, basic: string) {
    const { randomUUID } = await import('node:crypto');
    const { pathToFileURL } = await import('node:url');
    const source = path.resolve(core, 'packages/product-api/src/owner-inquiry');
    const { loadConfig } = await import(pathToFileURL(path.join(source, 'config.js')).href);
    const { authenticate } = await import(pathToFileURL(path.join(source, 'auth.js')).href);
    const dir = path.join(root, 'core-only');
    fs.mkdirSync(dir, { mode: 0o700 });
    const file = path.join(dir, 'authorization.json');
    fs.writeFileSync(path.join(dir, 'issuer-ca.pem'), tls.rootCA, { mode: 0o600 });
    fs.writeFileSync(file, JSON.stringify({
      version: 1, enabled: true, issuer: 'auth-service', auth_origin: origin, jwks_url: origin + keys,
      subject_id: subject, client_id: client, principal_id: randomUUID(), grant_id: randomUUID(), revision: 1,
      operations: ['resolve', 'send', 'result'], agent_id: 'agt_test', request_id: 'owner-query-' + randomUUID().replaceAll('-', ''),
      task_scope_sha256: '1'.repeat(64), message_sha256: '2'.repeat(64),
      expires_at: Date.now() + 60000, result_until: Date.now() + 120000,
    }), { mode: 0o600 });
    const urls: string[] = [];
    t.mock.method(https, 'request', (url: string, options: https.RequestOptions, done: (r: import('node:http').IncomingMessage) => void) => {
      assert.ok(url === origin + token || url === origin + keys);
      assert.ok(bound.server()?.listening);
      urls.push(url);
      return request(url, { ...options, port, headers: { ...options.headers, Host: authority } }, done);
    });
    const check = () => authenticate(loadConfig(file), basic, Date.now);
    assert.ok(await check() > Date.now());
    assert.deepEqual(urls, [origin + token, origin + keys]);
    return async () => {
      await assert.rejects(check(), (error: any) => error.status === 401);
      assert.deepEqual(urls, [origin + token, origin + keys, origin + token]);
    };
  }
  return { direct, ordinary, pairCore, keys, token };
}
