// The normal reporter may print operation arguments, SQL or custody in failures.
// Only expose a known test file, source position and counts to CI.
export default async function* traceReport(events) {
  let passed = 0;
  let failed = 0;
  for await (const { type, data } of events) {
    if (type === 'test:pass' && !data.skip && !data.todo) passed++;
    if (type === 'test:fail' || (type === 'test:pass' && (data.skip || data.todo))) {
      failed++;
      const file = /(?:^|\/)(trace-[a-z]+\.test\.ts)$/.exec(data.file ?? '')?.[1] ?? 'worker';
      const line = Number.isSafeInteger(data.line) ? data.line : 0;
      yield `Failed or omitted ${file} at line ${line}\n`;
    }
  }
  yield `WTI passed ${passed}, failed or omitted ${failed}\n`;
  if (!passed || failed) process.exitCode = 1;
}
