import { checkoutErrorAlert } from '../../src/lib/commerce/checkoutErrorAlert.js';
import { deliverEmailPayload } from './emailOutbox.js';

export async function handleCheckoutErrorAlert(request, env) {
  const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
  const authorization = request.headers.get('authorization') || '';
  if (!env.STATS_ORDERS_TOKEN || !authorization.startsWith('Bearer ')) return json({ error: 'Service authorization required.' }, 401);
  const digest = value => crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  const [expected, actual] = await Promise.all([
    digest(String(env.STATS_ORDERS_TOKEN)), digest(authorization.slice(7)),
  ]);
  const a = new Uint8Array(expected), b = new Uint8Array(actual);
  let different = 0;
  for (let index = 0; index < a.length; index++) different |= a[index] ^ b[index];
  if (different) return json({ error: 'Service authorization required.' }, 401);
  const body = await request.text();
  if (body.length > 8192) return json({ error: 'Alert payload too large.' }, 413);
  let value;
  try { value = JSON.parse(body); } catch { return json({ error: 'Invalid checkout alert.' }, 400); }
  const alert = checkoutErrorAlert(value);
  if (!alert) return json({ error: 'Invalid checkout alert.' }, 400);
  try {
    await deliverEmailPayload(env, alert);
    return json({ sent: true });
  } catch {
    return json({ error: 'Checkout alert email delivery failed.' }, 502);
  }
}
