// Full-suite reporter. Explicit baseline independent of test discovery.
// Additional tests are welcome. Renamed cases require reviewing the mapping.
const required = [
  'trace-boundary.test.ts|ACC-AWTA-009: only the six reviewed launches, no externally selected code or grants',
  'trace-boundary.test.ts|ACC-AWTA-002: no binding outside test V1, no direct issue from an unbound request',
  'trace-boundary.test.ts|ACC-AWTA-006: revocation is bound to one plan and closure, prior tickets have an independent horizon',
  'trace-boundary.test.ts|ACC-AWTA-002/009: inventory of Trace references and isolation-only hooks',
  'trace-control.test.ts|ACC-AWTA-006/009: parent-only startup, tokens, real directory, fenced readback and cleanup without EAPR',
  'trace-control.test.ts|ACC-AWTA-006/009: parent-only startup, tokens, real directory, fenced readback and cleanup with isolated EAPR resolution',
  'trace-control.test.ts|ACC-AWTA-006/009: parent-only startup, tokens, real directory, fenced readback and cleanup with podcast-five',
  'trace-control.test.ts|untrusted initiation produces no customer material',
  'trace-control.test.ts|unknown podcast profile or missing resolver refuses before custody',
  'trace-control.test.ts|private PG selection rejects external scripts and unknown backends',
  'trace-registry.test.ts|ACC-AWTA-001: recomputed outer checksums cannot substitute a manifest, source, registry, stage or version',
  'trace-registry.test.ts|ACC-AWTA-008: legacy arrays neither register nor grant Trace; standalone V1 grant is retained',
  'trace-scope.test.ts|ACC-AWTA-002/009: isolated real TLS direct issuer for both machine profiles',
  'trace-storage.test.ts|ACC-AWTA-004/006/007 single-use closure, serial grant history, transaction rollback and lost replies',
  'trace-storage.test.ts|ACC-AWTA-008 SERVICE issuance and repair, original version bump = true',
  'trace-storage.test.ts|ACC-AWTA-008 SERVICE issuance and repair, original version bump = false',
];

// The normal reporter may print operation arguments, SQL or custody in failures.
// Only expose a known test file, source position and counts to CI.
export default async function* traceReport(events) {
  const seen = new Set();
  let passed = 0;
  let failed = 0;
  for await (const { type, data } of events) {
    if (type === 'test:pass' && !data.skip && !data.todo) {
      passed++;
      if (data.nesting === 0) {
        const key = (data.file ?? '').split('/').at(-1) + '|' + data.name;
        if (seen.has(key)) failed++;
        seen.add(key);
      }
    }
    if (type === 'test:fail' || (type === 'test:pass' && (data.skip || data.todo))) {
      failed++;
      const file = /(?:^|\/)(trace-[a-z]+\.test\.ts)$/.exec(data.file ?? '')?.[1] ?? 'worker';
      const line = Number.isSafeInteger(data.line) ? data.line : 0;
      yield `Failed or omitted ${file} at line ${line}\n`;
    }
  }
  failed += required.filter(key => !seen.has(key)).length;
  yield `WTI passed ${passed}, failed or omitted ${failed}\n`;
  if (!passed || failed) process.exitCode = 1;
}
