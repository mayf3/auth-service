// CTR-CUT-003. This restricted library has no automatic service entry or business grant.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const bytes = readFileSync(new URL('./runtime-contract.json', import.meta.url));
const expected = 'eda96bedbb2728ee364d22796f6190707dde08f49fdb7eb076f3b46147198832';
if (createHash('sha256').update(bytes).digest('hex') !== expected) {
  throw new Error('Unreviewed V1 runtime bytes.');
}
const snapshot = JSON.parse(bytes.toString('utf8'));
const digest = createHash('sha256').update(JSON.stringify(snapshot.payload)).digest('hex');
if (digest !== 'ac2bc8c45ef4ef01eaa319da139133ef2ce7e1f503c931c43243eb4a6db3bd9d'
    || digest !== snapshot.runtimeDigest || snapshot.payload.contractVersion !== '1.18.0'
    || snapshot.payload.audienceRegistry.audiences.length !== 18) {
  throw new Error('Invalid V1 runtime.');
}
export const qualification = Object.freeze({
  kind: 'ENGINEERING_SUBSET', production: false, activationSteps: 0,
  version: '1.18.0', digest, businessIssuance: false,
});
export { createStateFServer } from './state-f/index.js';
export { startClosedWti } from './wti/index.js';
