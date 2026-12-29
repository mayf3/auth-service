import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifyRuntimeSnapshot } from './src/lib/oauth/v1/contract.ts';
import { loadCandidateSnapshot } from './tests/helpers/load-candidate-snapshot.ts';

const [file, kind] = process.argv.slice(2);
const snapshot = JSON.parse(readFileSync(file, 'utf8'));
if (kind === 'draft') {
  assert.equal(snapshot.payload.contractVersion, '1.19.0');
  assert.throws(() => verifyRuntimeSnapshot(snapshot),
    { message: 'Minimal Auth V1 runtime snapshot version is unsupported.' });
  assert.throws(() => loadCandidateSnapshot(file),
    { message: 'Candidate runtime snapshot version is unsupported.' });
  console.log(JSON.stringify({runtime: 'VERSION_UNSUPPORTED', candidate: 'VERSION_UNSUPPORTED'}));
} else {
  assert.equal(kind, 'main');
  assert.equal(verifyRuntimeSnapshot(snapshot).contractVersion, '1.18.0');
  loadCandidateSnapshot(file);
  console.log(JSON.stringify({runtime: 'READ_1_18', candidate: 'READ_1_18'}));
}
