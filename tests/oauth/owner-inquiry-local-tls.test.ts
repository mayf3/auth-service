import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';
import test, { type TestContext } from 'node:test';
import express from 'express';
import { ownerInquiryChannel } from '../../src/config/owner-inquiry-local-tls.js';
import { flag, host, makePKI, privateBind } from './owner-inquiry-local-fixture.js';

function setup(t: TestContext) {
  const root = fs.realpathSync(fs.mkdtempSync('/tmp/auth-private-tls-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const events: string[] = [];
  for (const method of ['warn', 'log'] as const) t.mock.method(console, method, (msg: string) => events.push(msg));
  const pki = makePKI(root);
  const app = express();
  const launch = (args = [flag, pki.dir], mode = 'v1') => {
    const channel = ownerInquiryChannel(args, mode);
    assert.ok(channel, 'even malformed selection must retain the business fence');
    channel.start(app);
    return channel;
  };
  return { ...pki, app, launch, events };
}

test('selected profile fails closed before binding on unsafe identity, location, options and mode', async (t) => {
  assert.equal(ownerInquiryChannel([], 'v1'), undefined);
  const f = setup(t);
  const bound = privateBind(t);
  const key = f.file('server-key.pem');
  const ca = f.file('issuer-ca.pem');
  const reject = (args?: string[], mode?: string) => {
    f.launch(args, mode);
    assert.equal(bound.mock.mock.callCount(), 0);
    assert.equal(f.events.pop(), '[owner-inquiry-tls] unavailable');
  };
  reject([flag]);
  reject([flag + '=' + f.dir]);
  reject([flag, f.dir, flag, f.dir]);
  reject([flag, 'relative']);
  reject(undefined, 'v1_shadow');
  reject(undefined, 'v0');
  fs.chmodSync(f.dir, 0o750);
  reject();
  fs.chmodSync(f.dir, 0o700);
  fs.symlinkSync(f.dir, f.dir + '-link');
  reject([flag, f.dir + '-link']);
  fs.chmodSync(key, 0o640);
  reject();
  fs.chmodSync(key, 0o600);
  fs.linkSync(ca, ca + '.extra');
  reject();
  fs.unlinkSync(ca + '.extra');
  fs.renameSync(key, key + '.real');
  reject();
  fs.symlinkSync(key + '.real', key);
  reject();
  fs.unlinkSync(key);
  fs.renameSync(key + '.real', key);
  f.write('server-key.pem', f.read('root.key'));
  reject();
  f.write('server-key.pem', f.read('leaf.key'));
  f.write('issuer-ca.pem', f.ca('wrong'));
  reject();
  f.write('issuer-ca.pem', Buffer.concat([f.rootCA, f.rootCA]));
  reject();
  f.write('issuer-ca.pem', f.rootCA);
  f.write('server-cert.pem', f.rootCA);
  reject();
  for (const options of [{ san: 'IP:127.0.0.2' }, { san: 'IP:127.0.0.1,DNS:localhost' },
    { purpose: 'clientAuth' }, { days: 2 }]) {
    f.leaf(options);
    reject();
  }
  f.leaf();
  const clock = t.mock.method(Date, 'now', () => 0);
  reject();
  clock.mock.mockImplementation(() => Number.MAX_SAFE_INTEGER);
  reject();
  clock.mock.restore();
  assert.deepEqual(f.events, []);
});

test('bind collision closes only the selected channel and no other listener is attempted', async (t) => {
  const f = setup(t);
  const occupied = net.createServer().listen(0, host);
  t.after(() => { occupied.close(); });
  await once(occupied, 'listening');
  const bound = privateBind(t, (occupied.address() as net.AddressInfo).port);
  const channel = f.launch();
  await once(bound.server()!, 'error');
  f.app.use(express.urlencoded({ extended: false }));
  f.app.use('/oauth', channel.fence);
  f.app.post('/oauth/token', (_req, res) => { res.status(204).end(); });
  const business = f.app.listen(0, host);
  t.after(() => { business.close(); });
  await once(business, 'listening');
  const port = (business.address() as net.AddressInfo).port;
  assert.notEqual(port, 14431);
  const post = (resource: string) => fetch('http://' + host + ':' + port + '/oauth/token', {
    method: 'POST', body: new URLSearchParams({ grant_type: 'client_credentials', resource }),
  });
  assert.equal((await post('agent-core-owner-inquiry-v1')).status, 400);
  assert.equal((await post('synthetic-other')).status, 204);
  assert.equal(bound.mock.mock.callCount(), 1);
  assert.equal(occupied.listening, true);
  assert.deepEqual(f.events, ['[owner-inquiry-tls] closed']);
});

test('trust expiry closes existing connections and stops the listener', { timeout: 5000 }, async (t) => {
  const f = setup(t);
  const bound = privateBind(t);
  const end = new X509Certificate(f.read('leaf.pem')).validToDate.getTime();
  t.mock.method(Date, 'now', () => end - 500);
  f.launch();
  const server = bound.server()!;
  await once(server, 'listening');
  const port = (server.address() as net.AddressInfo).port;
  assert.notEqual(port, 14431);
  const socket = tls.connect({ host, port, ca: f.rootCA, minVersion: 'TLSv1.3' });
  t.after(() => { socket.destroy(); server.close(); });
  await once(socket, 'secureConnect');
  await once(socket, 'close');
  assert.equal(server.listening, false);
  assert.deepEqual(f.events, ['[owner-inquiry-tls] listening', '[owner-inquiry-tls] closed']);
});
