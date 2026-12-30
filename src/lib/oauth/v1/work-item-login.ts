import type { HumanAudienceGrant, HumanClient } from '@prisma/client';
import { hash, requireFact, type Pair } from './work-item-evidence.js';

let installation: Pair | undefined;

export function installPair(value: Pair) {
  requireFact(!installation, 503);
  installation = value;
  return () => { if (installation === value) installation = undefined; };
}

export function pairId(pair: Pair) {
  return hash(JSON.stringify([pair.clientId, pair.loginAudience, pair.domainId, pair.submit,
    pair.clientCertSha256, pair.expiresAt,
    ...('loginOrigin' in pair && 'redirectUri' in pair ? [pair.loginOrigin, pair.redirectUri] : [])]));
}

// Extend only the already atomic session.created audit for this exact pairing.
// Never infer a session from a bearer, an account name or the latest login.
export function loginBinding(client: HumanClient, grant: HumanAudienceGrant | null,
  transactionId: string, expires: number) {
  const p = installation;
  if (!p || 'loginOrigin' in p || p.expiresAt <= Date.now() / 1000 || p.clientId !== client.clientId
    || p.loginAudience !== grant?.audienceId || client.clientType !== 'confidential_web'
    || client.clientAuthenticationMethod !== 'client_secret_basic') return undefined;
  return {
    hwi_login: transactionId, hwi_pair: pairId(p), hwi_exp: expires, hwi_client: client.version,
    hwi_grant: grant.version, hwi_source: grant.createdAt.toISOString(),
  };
}
