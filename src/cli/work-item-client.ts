import { readFileSync } from 'node:fs';
import { administerWorkItemClient } from '../lib/oauth/v1/work-item-client.js';
import { prisma } from '../lib/prisma.js';

// A controlled operator binds the exact approved descriptor bytes by digest.
// Feed the private manifest over stdin. Never echo a descriptor or DB error.
try {
  if (process.argv.length !== 3 || !/^[a-f0-9]{64}$/.test(process.argv[2]) || process.stdin.isTTY) {
    throw Error();
  }
  const receipt = await administerWorkItemClient(readFileSync(0), process.argv[2]);
  console.log(JSON.stringify({ ...receipt, resourceInvalidationVerified: false }));
} catch {
  console.error('No verified receipt. Reconcile the original operation before retrying.');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
