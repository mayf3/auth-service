import { randomBytes } from 'node:crypto';
import { directory } from './trace-listeners.js';
if (!process.connected || process.env.NODE_ENV !== 'test') process.exit(1);
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.once('message', (message: { root: string; publicKey: string; kid: string; resolver: boolean }) => {
  directory(message.root, message.publicKey, message.kid, message.resolver === true).catch(() => process.exit(1));
});
