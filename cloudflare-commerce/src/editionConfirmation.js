import { pendingOrderStatement } from './database.js';
import { assertEditionPoolsMigrated, editionReservationStatements } from './editionInventory.js';

const HOLD_MS = 10 * 60_000;
const encoder = new TextEncoder();

export function editionConfirmationEnabled(env) {
  return env.PAYPAL_ENV === 'sandbox' && env.EDITION_CONFIRMATION_ENABLED === 'true';
}

export function shouldConfirmEdition(item) {
  return ['chronicle', 'legend'].includes(item.seriesKey) && item.editionType === 'numbered' && Boolean(item.inventoryKey);
}

function unavailable(message) {
  return Object.assign(new Error(message), { status: 409 });
}

function poolsFor(items) {
  const pools = new Map();
  for (const item of items.filter(shouldConfirmEdition)) {
    const pool = pools.get(item.inventoryKey);
    if (pool) pool.quantity += item.quantity;
    else pools.set(item.inventoryKey, {
      inventoryKey: item.inventoryKey, imageId: item.imageId, seriesKey: item.seriesKey,
      title: item.imageTitle, size: item.size, editionLimit: item.editionLimit, quantity: item.quantity,
    });
  }
  return [...pools.values()];
}

async function currentPools(db, items, now) {
  const pools = poolsFor(items);
  const keys = JSON.stringify(pools.map(pool => pool.inventoryKey));
  const [inventory, numbers] = await db.batch([
    db.prepare(`
      SELECT b.*, i.baseline_sold AS ledger_baseline, i.checkout_sold, i.reserved_quantity,
        COALESCE((SELECT SUM(a.quantity) FROM edition_allocations a
          WHERE a.inventory_key = b.inventory_key AND a.status = 'reserved'), 0) AS allocation_reserved,
        COALESCE((SELECT SUM(a.quantity) FROM edition_allocations a
          WHERE a.inventory_key = b.inventory_key AND a.status = 'sold'), 0) AS allocation_sold,
        COALESCE((SELECT SUM(a.quantity) FROM edition_allocations a
          JOIN edition_checkout_holds h ON h.order_id = a.order_id
          WHERE a.inventory_key = b.inventory_key AND a.status = 'reserved'
            AND h.status = 'held' AND h.expires_at <= ?), 0) AS expired_quantity
      FROM edition_confirm_baselines b LEFT JOIN edition_inventory i USING (inventory_key)
      WHERE b.inventory_key IN (SELECT value FROM json_each(?))
    `).bind(now, keys),
    db.prepare(`
      SELECT n.inventory_key, n.number, n.status, n.order_id
      FROM edition_number_assignments n LEFT JOIN edition_checkout_holds h ON h.order_id = n.order_id
      WHERE n.inventory_key IN (SELECT value FROM json_each(?))
        AND (n.status = 'sold' OR (n.status = 'reserved' AND (h.status = 'capturing'
          OR (h.status = 'held' AND h.expires_at > ?))))
    `).bind(keys, now),
  ]);
  const byKey = new Map(inventory.results.map(row => [row.inventory_key, row]));
  return pools.map(pool => {
    const saved = byKey.get(pool.inventoryKey);
    if (!saved || saved.printed_quantity > pool.editionLimit ||
        saved.allocation_reserved !== (saved.reserved_quantity || 0) || saved.allocation_sold !== (saved.checkout_sold || 0) ||
        (saved.ledger_baseline !== null && saved.ledger_baseline !== saved.baseline_sold)) {
      throw unavailable('Inventory for one of the selected editions needs verification before checkout.');
    }
    const sold = saved.baseline_sold + (saved.checkout_sold || 0);
    const reserved = (saved.reserved_quantity || 0) - saved.expired_quantity;
    const available = pool.editionLimit - sold - reserved;
    if (available < pool.quantity) throw unavailable('There are no longer enough prints available for this selection.');
    const exactNumbers = saved.numbers_verified === 1;
    const active = numbers.results.filter(row => row.inventory_key === pool.inventoryKey);
    const used = new Set(active.map(row => row.number));
    if (exactNumbers && (active.filter(row => row.status === 'sold').length !== sold ||
        active.filter(row => row.status === 'reserved').length !== reserved ||
        active.some(row => row.number > pool.editionLimit))) {
      throw unavailable('The numbers for one of the selected editions need verification before checkout.');
    }
    const proposedNumbers = [];
    if (exactNumbers) {
      for (let number = 1; number <= pool.editionLimit && proposedNumbers.length < pool.quantity; number++) {
        if (!used.has(number)) proposedNumbers.push(number);
      }
    }
    return { ...pool, baselineSold: saved.baseline_sold, sold, available,
      readyToShip: Math.max(0, saved.printed_quantity - sold - reserved), numbers: proposedNumbers };
  });
}

function sealInput(quote, contact) {
  return JSON.stringify({ contact, items: quote.items.map(item => ({ imageId: item.imageId, productKey: item.productKey,
    inventoryKey: item.inventoryKey, quantity: item.quantity, editionLimit: item.editionLimit, unitPriceCents: item.unitPriceCents })),
  totals: [quote.merchandiseCents, quote.shippingCents, quote.taxCents, quote.totalCents],
  rules: [quote.tax.jurisdictionCode, quote.tax.rateBasisPoints, quote.promotion?.id, quote.promotion?.configVersion] });
}

async function signKey(env) {
  if (!env.EDITION_CONFIRMATION_SECRET || env.EDITION_CONFIRMATION_SECRET.length < 32) {
    throw Object.assign(new Error('Edition confirmation is unavailable. Please try again later.'), { status: 503 });
  }
  return crypto.subtle.importKey('raw', encoder.encode(env.EDITION_CONFIRMATION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const decode = value => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));

async function quoteFingerprint(quote, contact) {
  return encode(await crypto.subtle.digest('SHA-256', encoder.encode(sealInput(quote, contact))));
}

function approvedSelection(pools) {
  return pools.map(({ inventoryKey, quantity, readyToShip, numbers, baselineSold }) => ({ inventoryKey, quantity, readyToShip: Math.min(quantity, readyToShip), numbers, baselineSold }));
}

export async function proposeEditionConfirmation(env, quote, contact, at = new Date()) {
  const key = await signKey(env);
  const pools = await currentPools(env.DB, quote.items, at.toISOString());
  const proposal = { id: crypto.randomUUID(), expiresAt: new Date(at.getTime() + HOLD_MS).toISOString(),
    fingerprint: await quoteFingerprint(quote, contact), selection: approvedSelection(pools) };
  const payload = encode(encoder.encode(JSON.stringify(proposal)));
  const signature = encode(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
  return { token: `${payload}.${signature}`, expiresAt: proposal.expiresAt, items: pools };
}

export async function verifyEditionProposal(env, token, quote, contact, at = new Date()) {
  const key = await signKey(env);
  let proposal;
  try {
    if (typeof token !== 'string' || !/^[\w-]+\.[\w-]+$/.test(token) || token.length > 24000) throw Error();
    const [payload, signature] = token.split('.');
    if (!await crypto.subtle.verify('HMAC', key, decode(signature), encoder.encode(payload))) throw Error();
    proposal = JSON.parse(new TextDecoder().decode(decode(payload)));
    if (proposal.expiresAt <= at.toISOString() || proposal.fingerprint !== await quoteFingerprint(quote, contact)) throw Error();
  } catch {
    throw unavailable('Please refresh your quote and confirm the edition before paying.');
  }
  return proposal;
}

export async function getEditionCheckoutHold(db, id) {
  return db.prepare('SELECT * FROM edition_checkout_holds WHERE order_id = ?').bind(id).first();
}

export async function holdConfirmedEditions(db, proposal, details, at = new Date()) {
  const now = at.toISOString();
  const pools = await currentPools(db, details.verifiedItems, now);
  if (JSON.stringify(approvedSelection(pools)) !== JSON.stringify(proposal.selection)) {
    throw unavailable('Edition availability changed. Refresh the quote and confirm the new selection.');
  }
  await assertEditionPoolsMigrated(db, pools);

  const orderId = details.order.id;
  const expiresAt = new Date(at.getTime() + HOLD_MS).toISOString();
  const keys = JSON.stringify(pools.map(pool => pool.inventoryKey));
  const statements = [
    db.prepare(`UPDATE edition_checkout_holds SET status = 'expired'
      WHERE status = 'held' AND expires_at <= ? AND order_id IN (
        SELECT order_id FROM edition_allocations WHERE status = 'reserved'
          AND inventory_key IN (SELECT value FROM json_each(?))
      )`).bind(now, keys),
    pendingOrderStatement(db, details),
    db.prepare("INSERT INTO edition_checkout_holds (order_id, expires_at, status) VALUES (?, ?, 'held')").bind(orderId, expiresAt),
    ...editionReservationStatements(db, orderId, pools, now),
  ];
  for (const pool of pools) {
    for (const number of pool.numbers) {
      statements.push(db.prepare(`INSERT INTO edition_number_assignments (id, inventory_key, number, order_id, status)
        VALUES (?, ?, ?, ?, 'reserved')`).bind(crypto.randomUUID(), pool.inventoryKey, number, orderId));
    }
  }
  try {
    await db.batch(statements);
  } catch (error) {
    if (/constraint|edition .* (changed|unavailable)/i.test(error.message)) {
      throw unavailable('Edition availability changed. Refresh the quote and confirm the new selection.');
    }
    throw error;
  }
  return expiresAt;
}

export async function claimEditionCheckoutHold(db, id, at = new Date()) {
  const result = await db.prepare(`UPDATE edition_checkout_holds SET status = 'capturing'
    WHERE order_id = ? AND status = 'held' AND expires_at > ?`).bind(id, at.toISOString()).run();
  if (!result.meta?.changes) throw unavailable('This edition hold has expired or a payment is already being processed.');
}

export async function setEditionCheckoutHoldStatus(db, id, status, previous) {
  const result = await db.prepare('UPDATE edition_checkout_holds SET status = ? WHERE order_id = ? AND status = ?')
    .bind(status, id, previous).run();
  return Boolean(result.meta?.changes);
}

export function withConfirmedEditionNumbers(items, proposal) {
  const numbers = new Map(proposal.selection.map(pool => [pool.inventoryKey, [...pool.numbers]]));
  return items.map(item => numbers.has(item.inventoryKey)
    ? { ...item, editionNumbers: numbers.get(item.inventoryKey).splice(0, item.quantity) }
    : item);
}
