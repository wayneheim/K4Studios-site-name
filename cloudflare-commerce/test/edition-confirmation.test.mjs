import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from 'esbuild';

const productKey = 'legend-40x60-cotton-rag';
const key = series => `series:${series}:legend:${productKey}`;
const series = { tiers: ['legend', 'sketch'], excludeSizes: {}, editionData: { legend: { soldBySize: { '40" x 60"': 0 } } } };
const registry = { series: { 's-one': series, 's-two': series }, images: { 'i-Catalog1': 's-one', 'i-Catalog2': 's-two' } };
const payloadFor = (imageId = 'i-Catalog1', buyer = 'test') => ({
  items: [{ productKey, imageId, imageTitle: 'Fixture artwork', quantity: 1 }],
  buyer: { name: 'Test Buyer', email: `${buyer}@example.test`, phone: '2165550100' },
  shippingAddress: { addressLine1: '123 Test St', city: 'Test', stateCode: 'OH', postalCode: '44101', countryCode: 'US' },
});

function sandboxDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  const migrations = new URL('../migrations/', import.meta.url);
  for (const file of fs.readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(fs.readFileSync(new URL(file, migrations), 'utf8'));
  }
  return {
    sqlite,
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return {
        params: [],
        bind(...params) { this.params = params; return this; },
        async first() { return statement.get(...this.params) || null; },
        async all() { return { results: statement.all(...this.params) }; },
        run() { return { meta: statement.run(...this.params) }; },
        execute() { return /^\s*SELECT\b/i.test(sql) ? { results: statement.all(...this.params) } : this.run(); },
      };
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

const bundle = build({
  entryPoints: [fileURLToPath(new URL('../src/index.js', import.meta.url))],
  bundle: true, platform: 'node', format: 'cjs', write: false,
  plugins: [{ name: 'fixture-catalog', setup(builder) {
    builder.onLoad({ filter: /[\\/]seriesRegistry\.json$/ }, () => ({ contents: JSON.stringify(registry), loader: 'json' }));
  } }],
});

async function fixture(t) {
  const db = sandboxDatabase();
  const calls = { created: 0, captures: 0, captureStatus: 'COMPLETED', captureFailure: false };
  const units = new Map();
  const requests = new Map();
  const jobs = [];
  const module = { exports: {} };
  const env = {
    DB: db, PAYPAL_ENV: 'sandbox', CHECKOUT_ENABLED: 'true', EDITION_CONFIRMATION_ENABLED: 'true',
    EDITION_CONFIRMATION_SECRET: 'sandbox-synthetic-test-key-not-a-live-credential',
    PAYPAL_CLIENT_ID: 'local-mock-client', PAYPAL_CLIENT_SECRET: 'local-mock-secret', PAYPAL_WEBHOOK_ID: 'local-mock-webhook',
  };
  const provider = async (url, options = {}) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/oauth2/token')) return Response.json({ access_token: 'fixture-access' });
    if (path.endsWith('/verify-webhook-signature')) return Response.json({ verification_status: 'SUCCESS' });
    if (path === '/v2/checkout/orders') {
      const requestId = new Headers(options.headers).get('paypal-request-id');
      if (requests.has(requestId)) return Response.json({ id: requests.get(requestId), status: 'CREATED' });
      const id = `fixture-order-${++calls.created}`;
      requests.set(requestId, id);
      units.set(id, JSON.parse(options.body).purchase_units);
      return Response.json({ id, status: 'CREATED' });
    }
    const id = path.split('/')[4];
    if (units.has(id) && path.endsWith('/capture')) {
      calls.captures++;
      await calls.onCapture?.();
      if (calls.captureFailure) return Response.json({ message: 'Unknown sandbox outcome' }, { status: 503 });
      return Response.json({ purchase_units: [{ payments: { captures: [capture(id, calls.captureStatus)] } }] });
    }
    if (units.has(id)) return Response.json({ id, status: 'APPROVED', purchase_units: units.get(id) });
    throw new Error('Unexpected request in the isolated sandbox');
  };
  function capture(id, status = 'COMPLETED') {
    return { id: `capture-${id}`, status, amount: { value: units.get(id)[0].amount.value, currency_code: 'USD' },
      supplementary_data: { related_ids: { order_id: id } } };
  }
  vm.runInNewContext((await bundle).outputFiles[0].text, { module, exports: module.exports, crypto, URL, Request,
    Response, Headers, TextEncoder, TextDecoder, btoa, atob, fetch: provider, console: { error() {}, warn() {} } });
  t.after(async () => { await Promise.allSettled(jobs); db.sqlite.close(); });
  const call = async (path, body = {}) => {
    const result = await module.exports.default.fetch(new Request(`https://sandbox.fixture${path}`, {
      method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
    }), env, { waitUntil(job) { jobs.push(job); } });
    return { status: result.status, cache: result.headers.get('cache-control'), body: await result.json() };
  };
  function baseline(seriesId, sold, printed, verified) {
    const pool = key(seriesId);
    db.sqlite.prepare('INSERT INTO edition_confirm_baselines VALUES (?, ?, ?, ?)').run(pool, sold, printed, Number(verified));
    if (verified) for (let i = 1; i <= sold; i++) db.sqlite.prepare("INSERT INTO edition_number_assignments VALUES (?, ?, ?, NULL, 'sold')").run(`${pool}:${i}`, pool, i);
  }
  const webhook = (id, eventId) => call('/webhooks/paypal', { id: eventId, event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: capture(id) });
  const confirm = (payload, token) => call('/orders', { ...payload, editionConfirmationToken: token });
  const quote = async payload => {
    const result = await call('/quote', payload);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.cache, 'no-store');
    return result.body.editionConfirmation;
  };
  return { db, call, quote, confirm, webhook, baseline, calls, env };
}

test('sandbox requires explicit confirmation and holds the exact last copy once', async t => {
  const f = await fixture(t);
  f.baseline('s-one', 4, 5, true);
  const a = payloadFor(), b = payloadFor('i-Catalog1', 'second');
  const first = await f.quote(a), second = await f.quote(b);
  assert.deepEqual(first.items[0].numbers, [5]);
  assert.equal(first.items[0].available, 1);
  assert.equal(first.items[0].readyToShip, 1);
  assert.equal((await f.call('/orders', a)).status, 409);
  assert.equal((await f.confirm(b, first.token)).status, 409);
  assert.equal((await f.confirm({ ...a, shippingAddress: { ...a.shippingAddress, addressLine1: 'Other address' } }, first.token)).status, 409);
  assert.equal(f.calls.created, 0);
  const race = await Promise.all([f.confirm(a, first.token), f.confirm(b, second.token)]);
  assert.deepEqual(race.map(result => result.status).sort(), [201, 409]);
  const won = race.findIndex(result => result.status === 201);
  const order = race[won].body;
  const replay = await f.confirm(won === 0 ? a : b, won === 0 ? first.token : second.token);
  assert.equal(replay.body.orderId, order.orderId);
  assert.deepEqual(order.confirmedItems[0].editionNumbers, [5]);
  assert.equal(f.calls.created, 1);
  let entered, finish;
  const captureStarted = new Promise(resolve => { entered = resolve; });
  const captureResponse = new Promise(resolve => { finish = resolve; });
  f.calls.onCapture = () => { entered(); return captureResponse; };
  const callback = f.call(`/orders/${order.orderId}/capture`);
  try {
    await Promise.race([captureStarted, callback.then(response => { throw Error(JSON.stringify(response)); })]);
    assert.equal((await f.call(`/orders/${order.orderId}/capture`)).status, 409);
    assert.equal((await f.webhook(order.orderId, 'concurrent-completion')).status, 200);
  } finally {
    finish();
  }
  const payment = await callback;
  assert.equal(payment.status, 200, JSON.stringify(payment.body));
  assert.deepEqual(payment.body.confirmationItems[0].editionNumbers, [5]);
  assert.equal((await f.webhook(order.orderId, 'completed-replay')).status, 200);
  assert.equal((await f.call(`/orders/${order.orderId}/capture`)).body.alreadyCaptured, true);
  assert.equal(f.calls.captures, 1);
  assert.deepEqual({ ...f.db.sqlite.prepare('SELECT checkout_sold, reserved_quantity FROM edition_inventory').get() }, { checkout_sold: 1, reserved_quantity: 0 });
});

test('an expired mixed hold is returned as a unit and its old payment cannot capture', async t => {
  const f = await fixture(t);
  f.baseline('s-one', 4, 4, true);
  f.baseline('s-two', 4, 1, false);
  const mixed = payloadFor();
  mixed.items.push(...payloadFor('i-Catalog2').items);
  const proposal = await f.quote(mixed);
  assert.deepEqual(proposal.items.map(item => item.numbers), [[5], []]);
  assert.equal(proposal.items[1].readyToShip, 0);
  const old = await f.confirm(mixed, proposal.token);
  assert.equal(old.status, 201, JSON.stringify(old.body));
  f.db.sqlite.prepare("UPDATE edition_checkout_holds SET expires_at = '2000-01-01' WHERE order_id = ?").run(old.body.localOrderId);
  assert.equal((await f.call(`/orders/${old.body.orderId}/capture`)).status, 409);
  assert.equal(f.calls.captures, 0);
  const other = payloadFor();
  const renewed = await f.quote(other);
  assert.deepEqual(renewed.items[0].numbers, [5]);
  assert.equal((await f.confirm(other, renewed.token)).status, 201);
  assert.equal(f.db.sqlite.prepare("SELECT count(*) n FROM edition_allocations WHERE order_id = ? AND status = 'released'").get(old.body.localOrderId).n, 2);
  assert.equal((await f.quote(payloadFor('i-Catalog2'))).items[0].available, 1);
});

test('an uncertain capture keeps its edition until the signed webhook settles it', async t => {
  const f = await fixture(t);
  f.baseline('s-one', 4, 5, true);
  const payload = payloadFor();
  const order = await f.confirm(payload, (await f.quote(payload)).token);
  f.calls.captureFailure = true;
  assert.notEqual((await f.call(`/orders/${order.body.orderId}/capture`)).status, 200);
  f.db.sqlite.prepare("UPDATE edition_checkout_holds SET expires_at = '2000-01-01' WHERE order_id = ?").run(order.body.localOrderId);
  assert.equal((await f.call('/quote', payload)).status, 409);
  assert.equal(f.db.sqlite.prepare('SELECT status FROM edition_checkout_holds').get().status, 'capturing');
  assert.equal((await f.webhook(order.body.orderId, 'settled-after-timeout')).status, 200);
  assert.equal(f.db.sqlite.prepare('SELECT status FROM edition_checkout_holds').get().status, 'sold');
});

test('a declined payment releases the print and its exact number', async t => {
  const f = await fixture(t);
  f.baseline('s-one', 4, 5, true);
  const payload = payloadFor();
  const order = await f.confirm(payload, (await f.quote(payload)).token);
  f.calls.captureStatus = 'DENIED';
  assert.equal((await f.call(`/orders/${order.body.orderId}/capture`)).body.status, 'DENIED');
  assert.equal(f.db.sqlite.prepare('SELECT status FROM edition_checkout_holds').get().status, 'released');
  assert.deepEqual((await f.quote(payload)).items[0].numbers, [5]);
});

test('unverified pools fail closed and the disabled sandbox gate preserves the previous quote', async t => {
  const f = await fixture(t);
  assert.equal((await f.call('/quote', payloadFor())).status, 409);
  f.env.EDITION_CONFIRMATION_ENABLED = 'false';
  const old = await f.call('/quote', payloadFor());
  assert.equal(old.status, 200);
  assert.equal(old.body.editionConfirmation, undefined);
});
