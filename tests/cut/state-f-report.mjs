import { report } from './named-report.mjs';
// Only fixed test identities and aggregate results are safe to emit.
const required = [
  'ACC-CUT-004 independent binding, mTLS, signed SERVICE and current grant',
  'ACC-CUT-005 raw path, single read-only snapshot, no target expansion',
  'ACC-CUT-006 missing, mismatched, revoked, incomplete and unavailable differ',
  'ACC-CUT-004/006 revocation before release, stale proof and failed audit',
  'ACC-CUT-006 total deadline discards late read without retry',
  'ACC-CUT-005/006 PostgreSQL 16 exact projection and denied visibility',
];
export default report('State F', required,
  id => id === required.length - 1 ? 'state-f.pg.ts' : 'state-f.test.ts');
