import type { Request } from 'express';
import { prisma } from '../lib/prisma.js';
import { verifyV1DirectMachineToken, verifyDirectWithPublicKeys } from '../lib/oauth/v1/signer.js';

export const WORKFLOW_ADMISSION_AUDIENCE = 'identity-directory';
export const WORKFLOW_ADMISSION_SCOPE = 'auth.directory.read';

export class WorkflowAdmissionAuthError extends Error {
  constructor(public readonly status: 401 | 403, public readonly code: string) {
    super(code);
  }
}

// Invoked inside the route's whole-operation deadline, before any target read.
// Only the existing V1 verifier interprets JWTs; no second token protocol.
// Any currently-active canonical internal AGENT or SERVICE principal may call
// the directory (CTR-AID-002): no single-caller pin, no client pin, no
// caller-agentId requirement.
export async function authenticateWorkflowAdmission(req: Request): Promise<void> {
  return authenticate(req);
}

export function isolatedDirectoryVerifier(keys: Parameters<typeof verifyDirectWithPublicKeys>[2]) {
  if (process.env.NODE_ENV !== 'test' || process.env.JWT_PRIVATE_KEY || process.env.JWT_PRIVATE_KEY_FILE) {
    throw new Error('Verification-only directory requires the isolated fixture');
  }
  return (req: Request) => authenticate(req, keys);
}

async function authenticate(req: Request, keys?: Parameters<typeof verifyDirectWithPublicKeys>[2]): Promise<void> {
  const header = req.header('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7) : '';
  let claims;
  try {
    if (!token) throw new Error('missing');
    claims = keys ? verifyDirectWithPublicKeys(token, WORKFLOW_ADMISSION_AUDIENCE, keys)
      : verifyV1DirectMachineToken(token, WORKFLOW_ADMISSION_AUDIENCE);
  } catch {
    throw new WorkflowAdmissionAuthError(401, 'UNAUTHORIZED');
  }
  if ((claims.principal_type !== 'agent' && claims.principal_type !== 'service')
    || claims.scope !== WORKFLOW_ADMISSION_SCOPE) {
    throw new WorkflowAdmissionAuthError(403, 'ACCESS_DENIED');
  }
  const [principal, client] = await Promise.all([
    prisma.machinePrincipal.findUnique({
      where: { id: claims.sub },
      select: { id: true, principalType: true, agentId: true, status: true },
    }),
    prisma.machineClient.findUnique({
      where: { clientId: claims.client_id },
      select: { clientId: true, machinePrincipalId: true, status: true },
    }),
  ]);
  if (!principal || !client || principal.id !== claims.sub
    || client.clientId !== claims.client_id || client.machinePrincipalId !== claims.sub) {
    throw new WorkflowAdmissionAuthError(401, 'UNAUTHORIZED');
  }
  if (principal.status !== 'active' || client.status !== 'active'
    || (principal.principalType !== 'agent' && principal.principalType !== 'service')) {
    throw new WorkflowAdmissionAuthError(403, 'ACCESS_DENIED');
  }
}
