// Only public test coordinates leave the isolated database run.
import { basename } from 'node:path';
const expected = new Set([
  'ownerless-agent-principal-migration.test.ts|ownerless principal migration DB-AC1..DB-AC8 on a real temporary PostgreSQL',
  'ownerless-agent-principal-migration.test.ts|throwaway PostgreSQL construction failure cleanup is fault-injection safe',
  'mcp-conversation-audience-v1.test.ts|MCP SERVICE audience and all thirteen base projections survive website composition',
  'mcp-conversation-audience-v1.test.ts|MCP signed fixture proves the SERVICE profile and opaque exact scope with fail-closed negatives',
  'mcp-conversation-audience-v1.test.ts|actual generated loader accepts only the frozen source version, digest and authorization',
  'mcp-conversation-audience-v1.test.ts|real disposable PostgreSQL, generic SERVICE issuer and loopback HTTP preserve all authorization guards',
]);

export default async function* report(events) {
  const outstanding = new Set(expected);
  let failed = 0, passed = 0;
  for await (const { type, data } of events) {
    if (!['test:pass', 'test:fail'].includes(type)) continue;
    const key = basename(data.file ?? '') + '|' + data.name;
    if (type !== 'test:pass' || data.skip || data.todo || (!data.nesting && !outstanding.delete(key))) {
      failed++;
      const line = Number.isSafeInteger(data.line) ? data.line : 0;
      yield 'Failed or omitted migration test at line ' + line + '\n';
    } else {
      passed++;
    }
  }
  failed += outstanding.size;
  yield 'Migration tests passed ' + passed + ', failed or absent ' + failed + '\n';
  if (failed) process.exitCode = 1;
}
