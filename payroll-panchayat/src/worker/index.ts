// The Payroll Panchayat - Cloudflare Worker entry point.
// Static assets (the React app) are served by Workers Static Assets; only
// /api/* and /auth/* reach this code (see wrangler.jsonc assets.run_worker_first).

import { Hono } from 'hono';
import { authRoutes, requireUser } from './auth';
import { scheduled } from './cron';
import { HttpError, type AppEnv } from './lib';
import { admin } from './routes/admin';
import { desk } from './routes/desk';
import { insights } from './routes/insights';
import { me } from './routes/me';

const app = new Hono<AppEnv>();

// Security headers on every dynamic response. Authenticated payroll data must
// never be stored by browsers or shared caches.
app.use('*', async (c, next) => {
  await next();
  const path = new URL(c.req.url).pathname;
  // Static files carry their own headers (public/_headers); their responses are immutable.
  if (!path.startsWith('/api/') && !path.startsWith('/auth/') && path !== '/api' && path !== '/auth') return;
  c.res = new Response(c.res.body, c.res);
  const h = c.res.headers;
  h.set('Cache-Control', 'no-store');
  h.set('Pragma', 'no-cache');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'same-origin');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (c.env.APP_ORIGIN.startsWith('https://')) h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if ((h.get('Content-Type') ?? '').includes('application/json')) h.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
});

app.get('/api/health', (c) => c.json({ ok: true, service: 'payroll-panchayat' }));
app.route('/auth', authRoutes);

app.use('/api/*', requireUser);
app.route('/api', me);
app.route('/api/desk', desk);
app.route('/api/admin', admin);
app.route('/api/insights', insights);

app.all('/api/*', (c) => c.json({ error: { code: 'not_found', message: 'Not found.' } }, 404));
app.all('/auth/*', (c) => c.json({ error: { code: 'not_found', message: 'Not found.' } }, 404));
// Anything else that reaches the Worker is handed to the static assets (SPA fallback).
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: { code: err.code, message: err.message } }, err.status as 400);
  // Log the error type and route only - never request bodies or messages that could quote them.
  // Database errors are kept because they name constraints, not values.
  const msg = String(err.message ?? '');
  console.error(JSON.stringify({ level: 'error', path: new URL(c.req.url).pathname, method: c.req.method, error: err.name, detail: msg.startsWith('D1_') ? msg.slice(0, 160) : undefined }));
  return c.json({ error: { code: 'server_error', message: 'Something went wrong on our side. Please try again.' } }, 500);
});

export default { fetch: app.fetch, scheduled } satisfies ExportedHandler<AppEnv['Bindings']>;
export { app };
