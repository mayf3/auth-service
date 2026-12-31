import { constants, KeyObject, verify } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { constants as names } from 'node:http2';

const errors = {
  400: 'INVALID_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 405: 'METHOD_NOT_ALLOWED',
  429: 'RATE_LIMITED', 503: 'UNAVAILABLE', 504: 'TIMEOUT',
} as const;
type Failure = keyof typeof errors;
export class Refusal extends Error {
  constructor(readonly status: Failure) { super(errors[status]); }
}
export function requireFact(value: unknown, status: Failure = 503): asserts value {
  if (!value) throw new Refusal(status);
}
export function failure(cause: unknown) {
  const status = cause instanceof Refusal && Object.hasOwn(errors, cause.status) ? cause.status : 503;
  return { status, body: { error: errors[status] } };
}

export const client = /^mc_[A-Za-z0-9_-]{24}$/;
export const principal = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const managementScope = 'auth.identity.provision';
const prefix = '/api/v1/clients/';
// Node's standard lower-case field names, also used by the HTTP/1 parser.
const headers = new Set([names.HTTP2_HEADER_HOST, names.HTTP2_HEADER_AUTHORIZATION,
  names.HTTP2_HEADER_ACCEPT, 'connection', names.HTTP2_HEADER_CONTENT_LENGTH, names.HTTP2_HEADER_USER_AGENT]);
export function parseRequest(req: IncomingMessage, host: string) {
  requireFact(req.method === 'GET', 405);
  const raw = req.url ?? '';
  requireFact(req.httpVersion === '1.1' && raw.startsWith(prefix) && client.test(raw.slice(prefix.length)), 400);
  // Check the original pairs before relying on Node's folded headers.
  const seen = new Set<string>();
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const name = req.rawHeaders[i].toLowerCase();
    requireFact(headers.has(name) && !seen.has(name), 400);
    seen.add(name);
  }
  requireFact(req.headers.host === host && (req.headers['content-length'] ?? '0') === '0', 400);
  const authorization = req.headers.authorization;
  requireFact(authorization && authorization.startsWith('Bearer '), 401);
  return { target: raw.slice(prefix.length), token: authorization.slice(7) };
}

function decode(segment: string) {
  requireFact(/^[A-Za-z0-9_-]+$/.test(segment), 401);
  const bytes = Buffer.from(segment, 'base64url');
  requireFact(bytes.toString('base64url') === segment, 401);
  return bytes;
}

// Only the issuer's flat objects (no nested values, escaped member names or duplicate keys).
function object(segment: string, fields: string[]) {
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(decode(segment));
  const data = JSON.parse(text);
  requireFact(data && typeof data === 'object' && !Array.isArray(data), 401);
  requireFact(Object.keys(data).length === fields.length && fields.every(k => Object.hasOwn(data, k)), 401);
  requireFact(!text.includes('\\') && (text.match(/"[^"]*"\s*:/g) ?? []).length === fields.length, 401);
  return data as Record<string, unknown>;
}

export type Identity = { clientId: string; principalId: string };
export type Issuer = ReadonlyMap<string, KeyObject>;

// The frozen 1.18.0 V1 direct SERVICE profile only. No private keys or ambient issuer.
export function authenticate(token: string, issuer: Issuer, actor: Identity, now: number) {
  try {
    const parts = token.split('.');
    requireFact(parts.length === 3 && token.length <= 8192, 401);
    const [header, payload, signature] = parts;
    const h = object(header, ['alg', 'kid', 'typ']);
    requireFact(h.alg === 'RS256' && h.typ === 'JWT' && typeof h.kid === 'string', 401);
    const key = issuer.get(h.kid);
    requireFact(key && verify('RSA-SHA256', Buffer.from(header + '.' + payload),
      { key, padding: constants.RSA_PKCS1_PADDING }, decode(signature)), 401);
    const c = object(payload, ['iss', 'sub', 'aud', 'principal_type', 'client_id', 'token_use',
      'type', 'version', 'scope', 'jti', 'iat', 'nbf', 'exp']);
    requireFact(c.iss === 'auth-service' && c.aud === 'svc-auth' && c.version === 'v1'
      && c.principal_type === 'service' && c.type === 'access' && c.token_use === 'access'
      && typeof c.jti === 'string' && c.jti.length >= 16 && typeof c.sub === 'string'
      && principal.test(c.sub) && typeof c.client_id === 'string' && c.client_id.length, 401);
    const { iat, nbf, exp } = c;
    const at = Math.floor(now / 1000);
    requireFact(typeof iat === 'number' && typeof nbf === 'number' && typeof exp === 'number'
      && [iat, nbf, exp].every(Number.isSafeInteger) && nbf <= iat && iat <= at + 60
      && exp > iat && exp - iat <= 600 && exp > at - 60, 401);
    requireFact(c.scope === managementScope && actor.clientId === c.client_id && actor.principalId === c.sub, 403);
    return (exp + 60) * 1000;
  } catch (cause) {
    if (cause instanceof Refusal) throw cause;
    throw new Refusal(401);
  }
}
