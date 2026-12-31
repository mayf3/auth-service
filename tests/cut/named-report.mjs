export function report(label, required, fileFor) {
  if (!required.length || new Set(required).size !== required.length) throw new Error('Invalid expected tests');
  return async function* namedReport(events) {
    const seen = new Set();
    let failed = 0;
    for await (const { type, data } of events) {
      if (type !== 'test:pass' && type !== 'test:fail') continue;
      const id = required.indexOf(data.name);
      const expected = fileFor(id);
      if (type === 'test:fail' || data.skip || data.todo || data.nesting !== 0
          || id < 0 || seen.has(id) || data.file?.split('/').at(-1) !== expected) {
        const line = Number.isSafeInteger(data.details?.error?.cause?.lineNumber)
          ? data.details.error.cause.lineNumber : Number.isSafeInteger(data.line) ? data.line : 0;
        yield label + ' rejected case ' + (id + 1) + ' at line ' + line + '\n';
        const checkpoint = data.details?.error?.cause?.message;
        if (typeof checkpoint === 'string' && /^State F PG phase (?:[0-9]|1[0-2])$/.test(checkpoint)) {
          yield checkpoint + '\n';
        }
        failed++;
      } else {
        seen.add(id);
        yield 'PASS ' + required[id] + '\n';
      }
    }
    yield label + ' passed ' + seen.size + '/' + required.length + ', rejected ' + failed + '\n';
    if (seen.size !== required.length || failed) process.exitCode = 1;
  };
}
