import { report } from './named-report.mjs';

export default report('Closed WTI', [
  'closed listener permits only a public V1 JWKS and an unconditional broker denial',
  'both peers must prove the current identity on a fresh TLS 1.3 connection',
  'queries, proxy input, alternate methods, duplicate or framed probes never release keys',
  'missing controls, wrong installation, invalid key material and extra activation inputs fail before serving',
  'a new epoch or missing audit between admission and send invalidates the pending operation',
  'stop interrupts an admitted request before handoff and drains a pending TLS handshake',
  'the broker gets the same closed error without a challenge, continue or form parsing',
  'one authenticated transport is good for at most one release',
  'a lost control or audit during shutdown cannot certify a successful drain',
], () => 'wti.test.ts');
