import { createHmac, randomBytes, X509Certificate } from 'node:crypto';
import { createServer } from 'node:https';
import { isIP } from 'node:net';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { dedicatedPolicy, type ClientPolicy } from '../lib/oauth/v1/work-item-client.js';
import { requireFact } from '../lib/oauth/v1/work-item-evidence.js';
import { authenticateLogin, validateLogin } from '../lib/oauth/v1/work-item-flow.js';

// Only the private Auth origin receives a password. Neither the client nor
// the JSON attestation listener accepts login form fields.
export function createWorkItemLoginServer(policy: ClientPolicy, tls: { cert: Buffer | string; key: Buffer | string }) {
  const p = dedicatedPolicy(policy);
  const origin = new URL(p.loginOrigin);
  const cert = new X509Certificate(tls.cert);
  const name = origin.hostname.replace(/^\[|\]$/g, '');
  requireFact(!cert.ca && (isIP(name) ? cert.checkIP(name)
    : cert.checkHost(name, { wildcards: false, subject: 'never' })), 503);
  const secret = randomBytes(32);
  const csrf = (id: string, cookie: string) => createHmac('sha256', secret)
    .update(id + ':' + cookie).digest('hex');
  const app = express();
  app.disable('x-powered-by');
  app.enable('strict routing');
  app.enable('case sensitive routing');
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' " + new URL(p.redirectUri).origin,
      'X-Content-Type-Options': 'nosniff',
    });
    const fields = req.rawHeaders.filter((_, i) => i % 2 === 0).map(h => h.toLowerCase());
    if (!req.secure || Date.now() < Date.parse(cert.validFrom) || Date.now() >= Date.parse(cert.validTo)
      || Date.now()/1000 >= p.expiresAt || req.headers.host !== origin.host
      || fields.filter(h => h === 'host').length !== 1 || fields.filter(h => h === 'cookie').length > 1
      || fields.some(h => /^(forwarded$|x-forwarded-|x-real-ip$|proxy-|authorization$|early-data$)/.test(h))) {
      res.sendStatus(403);
      return;
    }
    next();
  });
  app.use(rateLimit({ windowMs: env.RATE_LIMIT_WINDOW_MS, limit: env.RATE_LIMIT_MAX_REQUESTS }));
  const endpoint = '/work-item/login';
  app.get(endpoint, (req, res, next) => {
    const { transaction } = z.object({ transaction: z.string().uuid() }).strict().parse(req.query);
    validateLogin(p, transaction).then(() => {
      const cookie = randomBytes(32).toString('hex');
      // Preserve Origin on the same-origin form POST without disclosing the transaction URL.
      res.setHeader('Referrer-Policy', 'strict-origin');
      res.setHeader('Set-Cookie', '__Host-hwi=' + cookie + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=300');
      res.type('html').send(`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>登录并返回待办</title><main><h1>登录并返回待办</h1><p>登录后请在原页面查看并选择。此处不会提交决定。</p>
<form method="post" action="${endpoint}">
<input type="hidden" name="transaction" value="${transaction}"><input type="hidden" name="csrf" value="${csrf(transaction, cookie)}">
<p><label>邮箱 <input name="email" type="email" autocomplete="username" required></label></p>
<p><label>密码 <input name="password" type="password" autocomplete="current-password" required></label></p>
<button>登录并返回</button></form></main></html>`);
    }).catch(next);
  });
  app.post(endpoint, rateLimit({ windowMs: env.RATE_LIMIT_WINDOW_MS, limit: env.RATE_LIMIT_LOGIN_MAX_FAILS }),
    express.urlencoded({ extended: false, limit: '8kb', parameterLimit: 4 }), (req, res, next) => {
      const form = z.object({ transaction: z.string().uuid(), csrf: z.string().regex(/^[a-f0-9]{64}$/),
        email: z.string().email(), password: z.string().min(1).max(1024) }).strict().parse(req.body);
      const matches = (req.headers.cookie ?? '').split(/;\s*/).filter(v => v.startsWith('__Host-hwi='));
      const cookie = matches[0]?.slice('__Host-hwi='.length);
      requireFact(matches.length === 1 && /^[a-f0-9]{64}$/.test(cookie) && req.originalUrl === endpoint
        && req.headers.origin === p.loginOrigin && form.csrf === csrf(form.transaction, cookie));
      authenticateLogin(p, form.transaction, form.email, form.password).then(url => {
        res.setHeader('Set-Cookie', '__Host-hwi=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0');
        res.status(303).setHeader('Location', url).end();
      }).catch(next);
    });
  app.use(((_error, _req, res, _next) => {
    res.status(403).type('text').send('无法完成登录，请从原入口重新开始。');
  }) as express.ErrorRequestHandler);
  app.use((_req, res) => { res.sendStatus(404); });
  return createServer({ key: tls.key, cert: tls.cert, minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3' }, app);
}
