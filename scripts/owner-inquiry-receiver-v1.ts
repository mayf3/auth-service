// Single-use Personal side. No Prisma client, database environment, control
// directory, credentials on argv, network listener or diagnostic payloads.
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { digest, requireState } from '../src/lib/oauth/v1/owner-inquiry.js';
import {
  createOnce, credentialSchema, filename, incoming, observe, readProtected,
  receive, recipientUid, send, syncDir,
} from './owner-inquiry-custody-v1.js';

const request = z.discriminatedUnion('op', [
  z.object({ op: z.literal('inspect') }).strict(),
  z.object({ op: z.literal('finish') }).strict(),
  z.object({ op: z.literal('deliver'), directoryDigest: z.string().regex(/^[a-f0-9]{64}$/),
    expires_at: z.number().int().safe().positive(), credential: credentialSchema }).strict(),
]);

function receiveOnce() {
  const dir = process.env.OWNER_INQUIRY_PERSONAL_DIR;
  requireState(process.argv.length === 2 && dir && process.getuid?.() === Number(recipientUid())
    && process.geteuid?.() === process.getuid() && process.env.DATABASE_URL === undefined
    && process.env.OWNER_INQUIRY_CONTROL_DIR === undefined && process.env.OWNER_INQUIRY_CUSTODY === undefined);
  const initial = observe(dir);
  for (let i = 0; i < 16; i++) {
    const message = request.parse(receive());
    requireState(isDeepStrictEqual(initial, observe(dir)));
    if (message.op === 'inspect') {
      send(initial);
      continue;
    }
    requireState(i > 0);
    if (message.op === 'finish') {
      send({ closed: true });
      return;
    }
    requireState(!initial.file && message.directoryDigest === digest(initial.directory)
      && Date.now() < message.expires_at);
    const temp = path.join(dir, incoming);
    const destination = path.join(dir, filename);
    createOnce(dir, incoming, message.credential);
    requireState(isDeepStrictEqual(readProtected(temp), message.credential) && Date.now() < message.expires_at);
    fs.linkSync(temp, destination);
    syncDir(dir);
    fs.unlinkSync(temp);
    syncDir(dir);
    const after = observe(dir);
    requireState(isDeepStrictEqual(after.directory, initial.directory) && after.file
      && isDeepStrictEqual(readProtected(destination), message.credential));
    send({ delivered: true });
    return;
  }
  throw new Error('CUSTODY_REFUSED');
}

try { receiveOnce(); } catch {
  process.stderr.write('{"status":"stopped","reason":"CUSTODY_REFUSED","retry":false}\n');
  process.exitCode = 1;
}
