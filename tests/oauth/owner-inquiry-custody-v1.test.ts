import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { filename, incoming, LocalCustody, observe } from '../../scripts/owner-inquiry-custody-v1.js';

// Fixture only. Exercise blocking anonymous descriptors and the receiver's
// actual entrypoint. Neither process changes UID or receives database access.
const pair = String.raw`
import os, socket, subprocess, sys
node, case = sys.argv[1:]
personal = os.environ['OWNER_INQUIRY_PERSONAL_DIR']
left, right = socket.socketpair()
assert (left.fileno(), right.fileno()) == (3,4)
receiver = subprocess.Popen([node, '--import', 'tsx', 'scripts/owner-inquiry-receiver-v1.ts'],
    stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, pass_fds=(3,))
left.close()
os.dup2(right.fileno(),3)
right.close()
fds = (3,)
if case in ('read', 'wrong-file'):
    name = 'different' if case == 'wrong-file' else 'owner-inquiry.client.json'
    assert os.open(os.path.join(personal,name), os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK) == 4
    fds = (3,4)
sender = subprocess.Popen([node, '--import', 'tsx', '--input-type=module', '-', case],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, pass_fds=fds)
for fd in fds:
    os.close(fd)
out, err = sender.communicate(sys.stdin.buffer.read(), timeout=5)
rout, rerr = receiver.communicate(timeout=5)
assert not (out or err or rout)
if receiver.returncode:
    assert rerr == b'{"status":"stopped","reason":"CUSTODY_REFUSED","retry":false}\n'
else:
    assert not rerr
print(sender.returncode,receiver.returncode)
`;

const fixture = String.raw`
import { mock } from 'node:test';
import fs from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { digest } from './src/lib/oauth/v1/owner-inquiry.ts';
import { LocalCustody, receive, send } from './scripts/owner-inquiry-custody-v1.ts';
const dir = process.env.OWNER_INQUIRY_PERSONAL_DIR;
const action = process.argv[2];
try {
  // Only the synthetic sender's JS identity check is simulated. The receiver
  // and protected-file verification use the actual unprivileged test UID.
  const simulated = process.getuid() + 1;
  mock.method(process, 'getuid', () => simulated);
  mock.method(process, 'geteuid', () => simulated);
  const local = new LocalCustody(dir);
  mock.restoreAll();
  const state = local.inspect();
  const credential = { connector_subject: randomUUID(), client_id: 'synthetic',
    client_secret: randomBytes(32).toString('base64url') };
  const expires_at = Date.now() + 5000;
  if (action === 'read' || action === 'wrong-file' || action === 'no-fd') {
    if (local.readback().client_id !== 'synthetic') throw new Error();
    local.finish();
  } else if (action === 'inspect') {
    local.finish();
  } else if (action === 'deliver') {
    local.release(credential, expires_at);
  } else if (action === 'replace-directory') {
    fs.renameSync(dir, dir + '-old');
    fs.mkdirSync(dir, { mode: 0o700 });
    local.release(credential, expires_at);
  } else {
    const frame = { op: 'deliver', directoryDigest: digest(state.directory), expires_at, credential };
    if (action === 'wrong-binding') frame.directoryDigest = '0'.repeat(64);
    if (action === 'expired') frame.expires_at = Date.now() - 1000;
    if (action === 'extra') frame.extra = true;
    if (action === 'malformed') frame.credential.client_secret = 'invalid';
    send(frame);
    if (action === 'drop-ack') fs.closeSync(3);
    else receive();
  }
} catch { process.exitCode = 1; }
`;

function isolated(run: (dir: string) => void) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'offline-custody-')));
  try {
    const dir = path.join(root, 'recipient');
    fs.mkdirSync(dir, { mode: 0o700 });
    run(dir);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function exercise(dir: string, action: string, expected: string | RegExp, env = {}) {
  const result = spawnSync('python3', ['-I', '-c', pair, process.execPath, action], {
    timeout: 12000, input: fixture, encoding: 'utf8',
    env: { PATH: process.env.PATH, TSX_DISABLE_CACHE: '1', OWNER_INQUIRY_PERSONAL_DIR: dir,
      OWNER_INQUIRY_RECIPIENT_UID: String(process.getuid!()), ...env },
  });
  assert.equal(result.status, 0, action);
  assert.equal(result.stderr.length, 0, action);
  if (typeof expected === 'string') assert.equal(result.stdout.trim(), expected, action);
  else assert.match(result.stdout.trim(), expected, action);
}

test('private snapshot, exclusive release, exact FD readback and refusal to overwrite', () => isolated((dir) => {
  exercise(dir, 'inspect', '0 0');
  assert.deepEqual(fs.readdirSync(dir), []);
  exercise(dir, 'deliver', '0 0');
  assert.deepEqual(fs.readdirSync(dir), [filename]);
  const before = observe(dir);
  assert.ok(before.file);
  exercise(dir, 'read', '0 0');
  exercise(dir, 'no-fd', '1 1');
  fs.copyFileSync(path.join(dir, filename), path.join(dir, 'different'));
  exercise(dir, 'wrong-file', '1 1');
  exercise(dir, 'deliver', '1 1');
  assert.deepEqual(observe(dir), before);
}));

test('fail before publication on endpoint drift or invalid delivery frame', () => isolated((dir) => {
  for (const action of ['wrong-binding', 'expired', 'extra', 'malformed', 'replace-directory']) {
    exercise(dir, action, '1 1');
    assert.deepEqual(fs.readdirSync(dir), []);
  }
}));

test('interrupted publication never permits a second release', () => isolated((dir) => {
  // Whether the peer observed closure before writing is intentionally unknown.
  exercise(dir, 'drop-ack', /^0 [01]$/);
  const after = observe(dir);
  assert.ok(after.file);
  exercise(dir, 'deliver', '1 1');
  assert.deepEqual(observe(dir), after);
}));

test('recipient rejects control and database environment, mismatched UID and unsafe directories', () => isolated((dir) => {
  exercise(dir, 'inspect', '1 1', { DATABASE_URL: 'unused' });
  exercise(dir, 'inspect', '1 1', { OWNER_INQUIRY_CONTROL_DIR: 'unused' });
  exercise(dir, 'inspect', '1 1', { OWNER_INQUIRY_RECIPIENT_UID: String(process.getuid!() + 1) });
  fs.chmodSync(dir, 0o755);
  exercise(dir, 'inspect', '1 1');
}));

test('reject same UID, links, permissive files and interrupted incoming files', () => isolated((dir) => {
  const previous = process.env.OWNER_INQUIRY_RECIPIENT_UID;
  try {
    process.env.OWNER_INQUIRY_RECIPIENT_UID = String(process.getuid!());
    assert.throws(() => new LocalCustody(dir), /CONFIGURATION_REFUSED/);
  } finally {
    if (previous === undefined) delete process.env.OWNER_INQUIRY_RECIPIENT_UID;
    else process.env.OWNER_INQUIRY_RECIPIENT_UID = previous;
  }
  const file = path.join(dir, filename);
  fs.writeFileSync(file, '{}', { mode: 0o600 });
  fs.linkSync(file, path.join(dir, 'other'));
  assert.throws(() => observe(dir));
  fs.unlinkSync(file);
  fs.symlinkSync('other', file);
  assert.throws(() => observe(dir));
  fs.unlinkSync(file);
  fs.writeFileSync(file, '{}', { mode: 0o600 });
  fs.chmodSync(file, 0o640);
  assert.throws(() => observe(dir));
  fs.unlinkSync(file);
  fs.writeFileSync(path.join(dir, incoming), '{}', { mode: 0o600 });
  assert.throws(() => observe(dir));
}));
