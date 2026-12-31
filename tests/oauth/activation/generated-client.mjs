// Keep the generated tree alive until the native engine loader and disconnect
// have both settled. A load failure fails the child; never connect to a DB.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const { Prisma, PrismaClient } = createRequire(import.meta.url)(resolve('node_modules/.prisma/client/index.js'));
const client = new PrismaClient().$extends({
  query: { $allOperations: ({ model, operation, args }) => Promise.resolve({ model, operation, args }) },
});
try {
  const operation = await client.machinePrincipal.findMany({
    select: { id: true, identityLifecycle: true, clients: { select: { accessGrants: true } } },
  });
  process.stdout.write(JSON.stringify({ models: Prisma.dmmf.datamodel, operation }));
} finally {
  await client.$disconnect();
}
