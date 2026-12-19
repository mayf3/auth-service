// Two short-lived processes, one supervisor-provided blocking socketpair.
// No listener, credential lookup service, shared directory or reconnect path.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { digest, requireState } from '../src/lib/oauth/v1/owner-inquiry.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const security = fs.constants.O_NOFOLLOW;
export const filename = 'owner-inquiry.client.json';
export const incoming = '.incoming.' + filename;
export const credentialSchema = z.object({
  connector_subject: z.string().uuid(), client_id: z.string().regex(/^[A-Za-z0-9._-]{1,256}$/),
  client_secret: z.string().regex(/^[a-zA-Z0-9_-]{43}$/),
}).strict();

export function checkedDirectory(value: string) {
  requireState(path.isAbsolute(value) && path.resolve(value) === fs.realpathSync(value)
    && path.resolve(value) !== path.resolve(root)
    && !path.resolve(value).startsWith(path.resolve(root) + path.sep), 'DIRECTORY_REFUSED');
  for (let d = path.resolve(value); d !== path.dirname(d); d = path.dirname(d)) {
    requireState(!fs.existsSync(path.join(d, '.git')), 'GIT_DIRECTORY_REFUSED');
  }
  const exact = fs.lstatSync(value, { bigint: true });
  requireState(exact.isDirectory() && Number(exact.uid) === process.getuid?.()
    && (exact.mode & 0o7777n) === 0o700n, 'DIRECTORY_REFUSED');
  return { path: path.resolve(value), dev: String(exact.dev), ino: String(exact.ino),
    birth: String(exact.birthtimeNs), uid: String(exact.uid) };
}
export function readProtected(file: string) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | security | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    requireState(stat.isFile() && stat.nlink === 1 && stat.uid === process.getuid?.()
      && (stat.mode & 0o7777) === 0o600 && stat.size <= 16384, 'FILE_REFUSED');
    const source = fs.readFileSync(fd, 'utf8').trim();
    const value: unknown = JSON.parse(source);
    requireState(JSON.stringify(value) === source, 'NON_CANONICAL_JSON');
    return value;
  } finally { fs.closeSync(fd); }
}
export function syncDir(location: string) {
  const fd = fs.openSync(location, fs.constants.O_RDONLY | security | fs.constants.O_DIRECTORY);
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
export function createOnce(dir: string, name: string, content: unknown) {
  const fd = fs.openSync(path.join(dir, name),
    fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | security, 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(content), 'utf8');
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  syncDir(dir);
}

const decimal = z.string().regex(/^(?:0|[1-9]\d{0,20})$/);
const identity = z.object({ dev: decimal, ino: decimal, birth: decimal, uid: decimal }).strict();
const snapshot = z.object({
  directory: identity.extend({ pathDigest: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
  file: identity.extend({ size: z.number().int().positive().max(16384), changed: decimal }).strict().nullable(),
}).strict();

export function recipientUid() {
  const uid = decimal.parse(process.env.OWNER_INQUIRY_RECIPIENT_UID);
  requireState(Number(uid) > 0 && Number(uid) < 0xffffffff, 'CONFIGURATION_REFUSED');
  return uid;
}

function protectedFile(stat: fs.BigIntStats, uid: string) {
  requireState(stat.isFile() && stat.nlink === 1n && String(stat.uid) === uid
    && (stat.mode & 0o7777n) === 0o600n && stat.size > 0n && stat.size <= 16384n, 'FILE_REFUSED');
  return { dev: String(stat.dev), ino: String(stat.ino), birth: String(stat.birthtimeNs),
    uid, size: Number(stat.size), changed: String(stat.ctimeNs) };
}

export function observe(dir: string) {
  const { path: location, ...metadata } = checkedDirectory(dir);
  requireState(location === dir && !fs.lstatSync(path.join(dir, incoming), { throwIfNoEntry: false }),
    'CUSTODY_DIRECTORY_REFUSED');
  const stat = fs.lstatSync(path.join(dir, filename), { bigint: true, throwIfNoEntry: false });
  return { directory: { ...metadata, pathDigest: digest(location) },
    file: stat ? protectedFile(stat, metadata.uid) : null };
}

// One bounded JSON line in flight. Never include the frame or parser error
// in diagnostics. A short write or disconnect is final for this invocation.
const channel = 3;
export function send(value: unknown) {
  const line = Buffer.from(JSON.stringify(value) + '\n');
  requireState(fs.fstatSync(channel).isSocket() && line.length <= 4096
    && fs.writeSync(channel, line) === line.length, 'CUSTODY_REFUSED');
}
export function receive(): unknown {
  requireState(fs.fstatSync(channel).isSocket(), 'CUSTODY_REFUSED');
  const line = Buffer.alloc(4096);
  let size = 0;
  while (size < line.length) {
    const n = fs.readSync(channel, line, size, line.length - size, null);
    requireState(n > 0, 'CUSTODY_REFUSED');
    size += n;
    if (line[size - 1] === 10) {
      const value: unknown = JSON.parse(line.toString('utf8', 0, size - 1));
      requireState(line.subarray(0, size).equals(Buffer.from(JSON.stringify(value) + '\n')), 'CUSTODY_REFUSED');
      return value;
    }
  }
  throw new Error('CUSTODY_REFUSED');
}

export class LocalCustody {
  private readonly uid = recipientUid();
  private initial?: z.infer<typeof snapshot>;

  constructor(private readonly recipient: string) {
    requireState(process.getuid?.() && process.getuid() !== Number(this.uid)
      && process.geteuid?.() === process.getuid() && path.isAbsolute(recipient)
      && path.resolve(recipient) === recipient, 'CONFIGURATION_REFUSED');
  }

  inspect() {
    send({ op: 'inspect' });
    const state = snapshot.parse(receive());
    requireState(state.directory.uid === this.uid && state.directory.pathDigest === digest(this.recipient)
      && (!this.initial || isDeepStrictEqual(this.initial, state)), 'CUSTODY_DRIFT');
    this.initial = state;
    return state;
  }

  // The supervisor opens only the existing, fixed Personal file, read-only
  // without following links. Compare its identity before reading any bytes.
  readback() {
    const { file } = this.inspect();
    const check = () => protectedFile(fs.fstatSync(4, { bigint: true }), this.uid);
    requireState(file && isDeepStrictEqual(file, check()), 'CUSTODY_REFUSED');
    const bytes = Buffer.alloc(file.size);
    requireState(fs.readSync(4, bytes, 0, bytes.length, 0) === bytes.length
      && isDeepStrictEqual(file, check()), 'CUSTODY_REFUSED');
    const value: unknown = JSON.parse(bytes.toString('utf8'));
    requireState(bytes.equals(Buffer.from(JSON.stringify(value))), 'NON_CANONICAL_JSON');
    return value;
  }

  release(credential: z.infer<typeof credentialSchema>, expires_at: number) {
    const { directory, file } = this.inspect();
    requireState(!file && Date.now() < expires_at, 'DELIVERY_UNKNOWN');
    send({ op: 'deliver', directoryDigest: digest(directory), expires_at, credential });
    requireState(isDeepStrictEqual(receive(), { delivered: true }), 'DELIVERY_UNKNOWN');
  }

  finish() {
    send({ op: 'finish' });
    requireState(isDeepStrictEqual(receive(), { closed: true }), 'CUSTODY_REFUSED');
  }
}
