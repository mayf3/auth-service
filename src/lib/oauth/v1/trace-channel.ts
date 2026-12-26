import type { IncomingMessage } from 'node:http';
import type { Server } from 'node:https';
import { TLSSocket } from 'node:tls';
import type { V1DirectTokenParams } from './direct.js';
import { V1OAuthError } from './errors.js';
import { OAuthHttpError } from '../../../utils/http-error.js';

export const traceResource = 'workflow-trace';
const peers = new WeakMap<TLSSocket, () => boolean>();
const verified = new WeakSet<IncomingMessage>();
const requests = new WeakMap<V1DirectTokenParams, () => boolean>();

/** Installed only on the isolated conformance server, before listen(). */
export function bindTraceTestChannel(server: Server, accepting: () => boolean) {
  if (process.env.NODE_ENV !== 'test' || process.env.AUTH_CONTRACT_MODE !== 'v1' || server.listening) {
    throw new Error('Trace conformance channel not available');
  }
  server.on('secureConnection', socket => {
    if (socket.getProtocol() === 'TLSv1.3' && socket.remoteAddress === '127.0.0.1'
      && socket.localAddress === '127.0.0.1') {
      peers.set(socket, () => server.listening && !socket.destroyed && accepting());
    }
  });
}

// Inspect before the form parser can discard unknown properties or overwrite a duplicate.
// Only the dedicated test router installs this hook. No request content is retained.
export function verifyTraceForm(req: IncomingMessage, _res: unknown, buffer: Buffer) {
  const form = buffer.toString('latin1');
  if (!/^[\x21-\x7e]+$/.test(form) || /%(?!20)/.test(form)) return;
  const parts = form.split('&');
  if (parts.length !== 3 || parts.some(part => !/^(grant_type|scope|resource)=[A-Za-z0-9._%+-]+$/.test(part))) return;
  const params = new URLSearchParams(form);
  if (params.get('resource') === traceResource && params.get('grant_type') === 'client_credentials'
    && params.has('scope')) verified.add(req);
}

export function bindTraceRequest(req: IncomingMessage & { originalUrl: string }, params: V1DirectTokenParams) {
  const socket = req.socket;
  const open = socket instanceof TLSSocket ? peers.get(socket) : undefined;
  if (!open?.()) throw new OAuthHttpError(400, 'invalid_target');
  const names = req.rawHeaders.filter((_, i) => i % 2 === 0).map(key => key.toLowerCase());
  if (!verified.delete(req) || req.originalUrl !== '/oauth/token'
    || req.headers.host !== '127.0.0.1:' + socket.localPort
    || !/^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? '')
    || ['content-type', 'authorization', 'host'].some(key => names.filter(name => name === key).length !== 1)
    || names.some(key => /^(forwarded|x-forwarded-.*|proxy-authorization|x-real-ip|content-encoding)$/.test(key))) {
    throw new OAuthHttpError(400, 'invalid_request');
  }
  if (!/^mc_[A-Za-z0-9_-]{24}$/.test(params.clientId) || !/^[A-Za-z0-9_-]{43}$/.test(params.clientSecret)
    || req.headers.authorization !== 'Basic ' + Buffer.from(params.clientId + ':' + params.clientSecret).toString('base64')) {
    throw new OAuthHttpError(401, 'invalid_client');
  }
  requests.set(params, open);
}

export function consumeTraceRequest(params: V1DirectTokenParams): () => void {
  if (params.resource !== traceResource) return () => {};
  const open = requests.get(params);
  requests.delete(params);
  const assertOpen = () => {
    if (!open?.()) throw new V1OAuthError('invalid_target', 'trace_channel_closed');
  };
  assertOpen();
  return assertOpen;
}
