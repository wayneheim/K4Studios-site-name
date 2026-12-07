import { checkoutErrorAlert } from '../../../src/lib/commerce/checkoutErrorAlert.js';
import { shoppingImageIds } from './v3/shopping.js';

export const CHECKOUT_ALERT_DAILY_LIMIT = 10;
export const CHECKOUT_ALERT_COOLDOWN_MS = 60 * 60 * 1000;
const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});

// Atomic D1 batch: concurrent errors cannot overspend the daily budget or
// reserve the same event/stage twice. Failed/uncertain sends still count.
export async function sendCheckoutErrorAlert(env, value, { now = Date.now() } = {}) {
  const alert = checkoutErrorAlert(value);
  if (!alert) return { status: 'invalid' };
  if (env.CHECKOUT_ALERTS_ENABLED !== 'true') return { status: 'disabled' };
  if (!env.DB || !env.K4_COMMERCE?.fetch || !env.STATS_ORDERS_TOKEN) return { status: 'unconfigured' };
  const day = dayFormatter.format(new Date(now));
  const attemptedAt = new Date(now).toISOString();
  const attemptId = crypto.randomUUID();
  // Tests use their own cooldown key, but share the same daily allowance.
  const stageKey = '$.' + (alert.test ? 'test' : alert.stage);
  try {
    const results = await env.DB.batch([
      env.DB.prepare(`UPDATE checkout_alert_state SET
        day = ?, attempts = CASE WHEN day = ? THEN attempts + 1 ELSE 1 END,
        stage_attempts = json_set(stage_attempts, ?, ?), last_attempt_id = ?
        WHERE singleton = 1 AND (day <> ? OR attempts < ?)
          AND COALESCE(json_extract(stage_attempts, ?), 0) <= ?
          AND NOT EXISTS (SELECT 1 FROM checkout_alert_attempts WHERE event_id = ?)`)
        .bind(day, day, stageKey, now, attemptId, day, CHECKOUT_ALERT_DAILY_LIMIT,
          stageKey, now - CHECKOUT_ALERT_COOLDOWN_MS, alert.eventId),
      env.DB.prepare(`INSERT INTO checkout_alert_attempts
        (event_id, attempt_id, day, stage, occurred_at, attempted_at, status)
        SELECT ?, ?, ?, ?, ?, ?, 'sending' FROM checkout_alert_state
        WHERE singleton = 1 AND last_attempt_id = ?`)
        .bind(alert.eventId, attemptId, day, alert.stage, alert.occurredAt, attemptedAt, attemptId),
    ]);
    if (Number(results[1]?.meta?.changes) !== 1) return { status: 'suppressed' };
    let status = 'failed', httpStatus = null;
    try {
      const response = await env.K4_COMMERCE.fetch(new Request('https://commerce.internal/admin/checkout-error-alert', {
        method: 'POST', headers: {
          authorization: `Bearer ${env.STATS_ORDERS_TOKEN}`, 'content-type': 'application/json',
        },
        body: JSON.stringify(alert), redirect: 'manual', signal: AbortSignal.timeout(20000),
      }));
      httpStatus = response.status;
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.sent === true) status = 'sent';
    } catch { /* A later eligible error may trigger another bounded attempt. */ }
    await env.DB.prepare('UPDATE checkout_alert_attempts SET status = ?, http_status = ? WHERE attempt_id = ?')
      .bind(status, httpStatus, attemptId).run();
    console.log(JSON.stringify({ event: 'checkout_error_alert', status, httpStatus }));
    return { status, httpStatus };
  } catch {
    // Never throw into raw-event logging or repeat a possibly successful send.
    console.error('Checkout alert failed; original checkout event remains recorded.');
    return { status: 'failed' };
  }
}

export async function notifyLoggedCheckoutError(env, eventType, targetId, extras, rawResult, occurredAt) {
  if (eventType !== 'native_checkout_error') return;
  return sendCheckoutErrorAlert(env, {
    eventId: rawResult?.meta?.last_row_id,
    stage: extras.sourceLayer,
    occurredAt,
    imageIds: shoppingImageIds(targetId),
  });
}

// The caller enforces the existing Stats administrator login.
export async function handleCheckoutAlertsAdmin(request, env) {
  const path = new URL(request.url).pathname;
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Authorization' };
  const json = (body, status = 200) => Response.json(body, { status, headers });
  if (path === '/__k4stats/checkout-alerts' && request.method === 'GET') {
    const state = await env.DB.prepare('SELECT day, attempts FROM checkout_alert_state WHERE singleton = 1').first();
    const recent = await env.DB.prepare('SELECT day, stage, occurred_at, attempted_at, status, http_status FROM checkout_alert_attempts ORDER BY attempted_at DESC LIMIT 10').all();
    return json({ enabled: env.CHECKOUT_ALERTS_ENABLED === 'true', dailyLimit: CHECKOUT_ALERT_DAILY_LIMIT,
      timeZone: 'America/New_York', cooldownMinutes: 60, state, recent: recent.results || [] });
  }
  if (path === '/__k4stats/checkout-alerts/test' && request.method === 'POST') {
    const origin = request.headers.get('origin');
    if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
      return json({ error: 'Cross-site request rejected.' }, 403);
    }
    const result = await sendCheckoutErrorAlert(env, {
      eventId: 'test:' + crypto.randomUUID(), stage: 'config', occurredAt: new Date().toISOString(), imageIds: [],
    });
    return json(result, result.status === 'sent' ? 200 : result.status === 'suppressed' ? 429 : 503);
  }
  return json({ error: 'Not found.' }, 404);
}
