import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { sendCheckoutErrorAlert, notifyLoggedCheckoutError } from '../src/analytics/checkout-alerts.js';
import { checkoutErrorAlert, CHECKOUT_ERROR_STAGES } from '../../src/lib/commerce/checkoutErrorAlert.js';
import worker from '../src/analytics/worker.js';
import { handleCheckoutErrorAlert } from '../../cloudflare-commerce/src/checkoutErrorAlerts.js';
import {Miniflare} from 'miniflare';
import {build} from 'esbuild';

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(new URL('../migrations/2026-12-07-add-checkout-error-alerts.sql', import.meta.url), 'utf8'));
  const query = (sql, params = []) => ({
    bind: (...values) => query(sql, values),
    async run() { const r = db.prepare(sql).run(...params); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; },
    async first() { return db.prepare(sql).get(...params); },
    async all() { return { results: db.prepare(sql).all(...params) }; },
    execute() { const r = db.prepare(sql).run(...params); return { meta: { changes: r.changes } }; },
  });
  const sent = [];
  const env = {
    CHECKOUT_ALERTS_ENABLED: 'true', STATS_ORDERS_TOKEN: 'local-test-only',
    DB: { prepare: sql => query(sql), async batch(statements) {
      db.exec('BEGIN');
      try { const results = statements.map(s => s.execute()); db.exec('COMMIT'); return results; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    } },
    K4_COMMERCE: { async fetch(request) { sent.push(request); return Response.json({ sent: true }); } },
  };
  return { db, env, sent, close: () => db.close() };
}
const initial = Date.parse('2026-12-07T14:25:12Z');
const alert = (eventId = '1', stage = 'config') => ({ eventId, stage, occurredAt: new Date(initial).toISOString(), imageIds: ['i-xr5chJG'] });

test('concurrent errors, replayed IDs, and repeated stages cannot overspend the quota', async () => {
  const f = fixture();
  try {
    const outcomes = await Promise.all(Array.from({ length: 30 }, (_, i) => sendCheckoutErrorAlert(f.env, alert(String(i + 1)), { now: initial })));
    assert.equal(outcomes.filter(r => r.status === 'sent').length, 1);
    assert.equal(f.sent.length, 1);
    assert.equal((await sendCheckoutErrorAlert(f.env, alert('1'), { now: initial + 3600000 })).status, 'suppressed');
    for (let i = 1; i < 10; i++) assert.equal((await sendCheckoutErrorAlert(f.env, alert(String(100 + i)), { now: initial + i * 3600000 })).status, 'sent');
    assert.equal((await sendCheckoutErrorAlert(f.env, alert('999', 'quote'), { now: initial + 10 * 3600000 })).status, 'suppressed');
    assert.equal(f.sent.length, 10);
    assert.equal(f.db.prepare('SELECT attempts FROM checkout_alert_state').get().attempts, 10);
  } finally { f.close(); }
});

test('daily limit resets at Eastern midnight while stage cooldown survives the boundary', async () => {
  const f = fixture();
  try {
    const before = Date.parse('2026-12-08T04:59:00Z'), after = Date.parse('2026-12-08T05:01:00Z');
    assert.equal((await sendCheckoutErrorAlert(f.env, alert('1'), { now: before })).status, 'sent');
    assert.equal((await sendCheckoutErrorAlert(f.env, alert('2'), { now: after })).status, 'suppressed');
    assert.equal((await sendCheckoutErrorAlert(f.env, alert('3', 'quote'), { now: after })).status, 'sent');
    const state = f.db.prepare('SELECT day, attempts FROM checkout_alert_state').get();
    assert.equal(state.day, '2026-12-08'); assert.equal(state.attempts, 1);
  } finally { f.close(); }
});

test('failed and uncertain sends count against the cap and never schedule retries', async () => {
  const f = fixture();
  try {
    let calls = 0;
    f.env.K4_COMMERCE.fetch = async () => { calls++; throw Error('offline'); };
    assert.equal((await sendCheckoutErrorAlert(f.env, alert(), { now: initial })).status, 'failed');
    assert.equal((await sendCheckoutErrorAlert(f.env, alert('2'), { now: initial + 1 })).status, 'suppressed');
    assert.equal(calls, 1);
    assert.equal(f.db.prepare('SELECT attempts FROM checkout_alert_state').get().attempts, 1);
    assert.equal(f.db.prepare('SELECT status FROM checkout_alert_attempts').get().status, 'failed');
    f.env.K4_COMMERCE.fetch = async () => Response.json({ sent: false });
    assert.equal((await sendCheckoutErrorAlert(f.env, alert('3'), { now: initial + 3600000 })).status, 'failed');
  } finally { f.close(); }
});

test('unknown stages, cancellations, ordinary browsing, and failed raw inserts never send', async () => {
  const f = fixture();
  try {
    for (const stage of ['paypal_cancel', 'card_cancel', '__proto__', 'unknown']) assert.equal(checkoutErrorAlert(alert('1', stage)), null);
    for (const type of ['native_checkout_cancel', 'native_cart_view', 'page_view']) await notifyLoggedCheckoutError(f.env, type, 'cart:i-xr5chJG', { sourceLayer: 'config' }, { meta: { last_row_id: 1 } }, new Date());
    await notifyLoggedCheckoutError(f.env, 'native_checkout_error', 'cart:i-xr5chJG', { sourceLayer: 'config' }, {}, new Date());
    assert.equal(f.sent.length, 0);
    f.env.CHECKOUT_ALERTS_ENABLED = 'false';
    assert.equal((await sendCheckoutErrorAlert(f.env, alert())).status, 'disabled');
    f.env.CHECKOUT_ALERTS_ENABLED = 'true';
    f.env.DB.batch = async () => { throw Error('D1 unavailable'); };
    assert.equal((await sendCheckoutErrorAlert(f.env, alert())).status, 'failed');
    assert.equal(f.sent.length, 0);
  } finally { f.close(); }
});

test('all ten supported stages share one daily allowance; payload omits customer data', async () => {
  const f = fixture();
  try {
    for (const [i, stage] of Object.keys(CHECKOUT_ERROR_STAGES).entries()) assert.equal((await sendCheckoutErrorAlert(f.env, alert(String(i + 1), stage), { now: initial })).status, 'sent');
    const request = f.sent[0];
    assert.equal(request.url, 'https://commerce.internal/admin/checkout-error-alert');
    assert.equal(request.headers.get('authorization'), 'Bearer local-test-only');
    assert.deepEqual(await request.json(), { notificationType: 'merchant_checkout_error', mode: 'live', ...alert(), page: '/cart', test: false });
    assert.equal((await sendCheckoutErrorAlert(f.env, alert('test:00000000-0000-4000-8000-000000000001'), { now: initial })).status, 'suppressed');
  } finally { f.close(); }
});

test('Stats test/status endpoints require admin auth and reject cross-site tests', async () => {
  const f = fixture();
  try {
    f.env.ANALYTICS_PASSWORD = 'local-test-password';
    const base = 'https://edge.k4studios.com/__k4stats/checkout-alerts';
    const headers = { authorization: 'Basic ' + btoa('k4admin:local-test-password') };
    assert.equal((await worker.fetch(new Request(base), f.env, {})).status, 401);
    assert.equal((await worker.fetch(new Request(base + '/test', { method: 'POST' }), f.env, {})).status, 401);
    assert.equal((await worker.fetch(new Request(base + '/test', { method: 'POST', headers: { ...headers, origin: 'https://elsewhere.test' } }), f.env, {})).status, 403);
    assert.equal((await worker.fetch(new Request(base + '/test', { method: 'POST', headers }), f.env, {})).status, 200);
    const response = await worker.fetch(new Request(base, { headers }), f.env, {});
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const data = await response.json();
    assert.equal(data.dailyLimit, 10); assert.equal(data.state.attempts, 1);
    assert.equal(data.recent[0].status, 'sent');
  } finally { f.close(); }
});

test('commerce rejects unauthenticated alert calls before sending an email', async () => {
  const response = await handleCheckoutErrorAlert(new Request('https://commerce.internal/admin/checkout-error-alert', {
    method: 'POST', body: JSON.stringify(alert()),
  }), { PAYPAL_ENV: 'live', STATS_ORDERS_TOKEN: 'local-test-only' });
  assert.equal(response.status, 401);
});

test('the deployed analytics collector sends only after successfully inserting the raw error', async () => {
  for (const failInsert of [false, true]) {
    const f = fixture();
    try {
      let inserted = false;
      const prepare = f.env.DB.prepare;
      f.env.DB.prepare = sql => {
        if (/checkout_alert/.test(sql)) return prepare(sql);
        return { bind() { return this; }, async first() { return null; }, async run() {
          if (/INSERT INTO raw_events/.test(sql)) {
            if (failInsert) throw Error('raw insert failed');
            inserted = true;
          }
          return { meta: { last_row_id: 555 } };
        } };
      };
      f.env.K4_COMMERCE.fetch = async request => {
        assert.equal(inserted, true);
        f.sent.push(request);
        return Response.json({ sent: true });
      };
      const pending = [];
      const request = new Request('https://edge.k4studios.com/__k4e', {
        method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 Chrome/158.0', origin: 'https://www.k4studios.com' },
        body: JSON.stringify({ event: 'native_checkout_error', source_layer: 'config', image_id: 'cart:i-xr5chJG', page_path: '/cart', session_id: 'test-session-1', visitor_id: 'test-visitor-1' }),
      });
      const response = await worker.fetch(request, f.env, { waitUntil: p => pending.push(p) });
      assert.equal(response.status, 204);
      await Promise.all(pending);
      assert.equal(f.sent.length, failInsert ? 0 : 1);
      if (!failInsert) assert.equal((await f.sent[0].json()).eventId, '555');
    } finally { f.close(); }
  }
});

test('the courier signs only the sanitized alert for the configured email service', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async (url, options) => {
      calls++;
      assert.equal(url, 'https://email.example.test/send');
      const { headers, body } = options;
      const signature = crypto.createHmac('sha256', 'local-email-test-secret').update(headers['x-k4-timestamp'] + '.' + body).digest('hex');
      assert.equal(headers['x-k4-signature'], signature);
      assert.equal(options.redirect, 'manual');
      assert.equal(body.includes('private@example.test'), false);
      assert.equal(body.includes('arbitrary-recipient'), false);
      return Response.json({ success: true });
    };
    const env = { STATS_ORDERS_TOKEN: 'local-test-only', ORDER_EMAIL_SHARED_SECRET: 'local-email-test-secret', ORDER_EMAIL_ENDPOINT: 'https://email.example.test/send' };
    const request = () => new Request('https://commerce.internal/admin/checkout-error-alert', {
      method: 'POST', headers: { authorization: 'Bearer local-test-only' },
      body: JSON.stringify({ ...alert(), buyerEmail: 'private@example.test', to: 'arbitrary-recipient' }),
    });
    assert.equal((await handleCheckoutErrorAlert(request(), env)).status, 200);
    assert.equal(calls, 1);
    const wrong = request(); wrong.headers.set('authorization', 'Bearer wrong-token');
    assert.equal((await handleCheckoutErrorAlert(wrong, env)).status, 401);
    assert.equal(calls, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test('the real Cloudflare runtime delivers through a service binding with the deployed compatibility date', async () => {
  const bundled = await build({stdin: {contents: `import {sendCheckoutErrorAlert} from './cloudflare-worker/src/analytics/checkout-alerts.js';
    export default {async fetch(request,env){return Response.json(await sendCheckoutErrorAlert(env,{eventId:'1',stage:'config',occurredAt:'2026-12-07T14:25:12Z',imageIds:['i-xr5chJG']}));}};`,
    resolveDir: process.cwd(), loader: 'js'}, bundle: true, platform: 'browser', format: 'esm', write: false});
  let sent = 0;
  const mf = new Miniflare({modules: true, compatibilityDate: '2024-01-01', script: bundled.outputFiles[0].text,
    d1Databases: ['DB'], bindings: {CHECKOUT_ALERTS_ENABLED: 'true', STATS_ORDERS_TOKEN: 'local-runtime-test'},
    serviceBindings: {K4_COMMERCE: async request => {
      assert.equal(request.headers.get('authorization'), 'Bearer local-runtime-test');
      assert.equal((await request.json()).stage, 'config');
      sent++; return Response.json({sent: true});
    }},
  });
  try {
    const db = await mf.getD1Database('DB');
    const migration = fs.readFileSync(new URL('../migrations/2026-12-07-add-checkout-error-alerts.sql', import.meta.url), 'utf8').replace(/^--.*$/gm, '');
    for (const statement of migration.split(';').filter(s => s.trim())) await db.prepare(statement).run();
    const result = await (await mf.dispatchFetch('https://local.test')).json();
    assert.equal(result.status, 'sent');
    assert.equal(sent, 1);
    const row = await db.prepare('SELECT status FROM checkout_alert_attempts').first();
    assert.equal(row.status, 'sent');
  } finally {await mf.dispose();}
});
