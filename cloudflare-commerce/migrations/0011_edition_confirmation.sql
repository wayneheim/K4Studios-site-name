CREATE TABLE edition_confirm_baselines (
  inventory_key TEXT PRIMARY KEY,
  baseline_sold INTEGER NOT NULL CHECK (baseline_sold >= 0),
  printed_quantity INTEGER NOT NULL CHECK (printed_quantity >= 0),
  numbers_verified INTEGER NOT NULL DEFAULT 0 CHECK (numbers_verified IN (0, 1))
);

CREATE TABLE edition_checkout_holds (
  order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('held', 'capturing', 'expired', 'sold', 'released'))
);

CREATE INDEX idx_edition_checkout_holds_expiry ON edition_checkout_holds(status, expires_at);

CREATE TABLE edition_number_assignments (
  id TEXT PRIMARY KEY,
  inventory_key TEXT NOT NULL REFERENCES edition_confirm_baselines(inventory_key),
  number INTEGER NOT NULL CHECK (number > 0),
  order_id TEXT REFERENCES edition_checkout_holds(order_id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('reserved', 'sold', 'released')),
  CHECK (order_id IS NOT NULL OR status = 'sold')
);

CREATE UNIQUE INDEX idx_edition_number_active ON edition_number_assignments(inventory_key, number)
  WHERE status IN ('reserved', 'sold');

CREATE INDEX idx_edition_number_order ON edition_number_assignments(order_id, inventory_key);

-- The initial purchase must use the verified baseline. A changed baseline
-- requires reconciliation rather than merging a new count into a live pool.
CREATE TRIGGER guard_confirmed_edition_baseline BEFORE INSERT ON edition_allocations
WHEN EXISTS (SELECT 1 FROM edition_checkout_holds WHERE order_id = NEW.order_id AND status = 'held')
BEGIN
  SELECT RAISE(ABORT, 'Edition baseline changed') WHERE NOT EXISTS (
    SELECT 1 FROM edition_confirm_baselines b JOIN edition_inventory i USING (inventory_key)
    WHERE b.inventory_key = NEW.inventory_key AND b.baseline_sold = i.baseline_sold
  );
END;

CREATE TRIGGER guard_edition_number BEFORE INSERT ON edition_number_assignments
WHEN NEW.order_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'Edition number unavailable') WHERE NOT EXISTS (
    SELECT 1 FROM edition_confirm_baselines b
    JOIN edition_inventory i USING (inventory_key)
    JOIN edition_allocations a USING (inventory_key)
    WHERE b.inventory_key = NEW.inventory_key AND b.numbers_verified = 1
      AND a.order_id = NEW.order_id AND a.status = 'reserved'
      AND NEW.number <= i.edition_limit
  );
END;

-- Only untouched holds may expire. The expiry and release run together, so
-- a concurrent capture claim cannot race the return of those prints to stock.
CREATE TRIGGER expire_edition_checkout_hold AFTER UPDATE OF status ON edition_checkout_holds
WHEN OLD.status = 'held' AND NEW.status = 'expired'
BEGIN
  UPDATE edition_inventory
  SET reserved_quantity = reserved_quantity - (
    SELECT quantity FROM edition_allocations a
    WHERE a.order_id = NEW.order_id AND a.inventory_key = edition_inventory.inventory_key AND a.status = 'reserved'
  )
  WHERE inventory_key IN (
    SELECT inventory_key FROM edition_allocations WHERE order_id = NEW.order_id AND status = 'reserved'
  );
  UPDATE edition_allocations SET status = 'released'
  WHERE order_id = NEW.order_id AND status = 'reserved';
END;

CREATE TRIGGER settle_edition_numbers AFTER UPDATE OF status ON edition_allocations
WHEN OLD.status IN ('reserved', 'sold') AND NEW.status IN ('sold', 'released') AND OLD.status <> NEW.status
BEGIN
  UPDATE edition_number_assignments SET status = NEW.status
  WHERE order_id = NEW.order_id AND inventory_key = NEW.inventory_key AND status = OLD.status;
END;

CREATE TRIGGER guard_cancel_during_edition_capture BEFORE UPDATE OF status ON orders
WHEN NEW.status = 'canceled' AND EXISTS (
  SELECT 1 FROM edition_checkout_holds WHERE order_id = OLD.id AND status = 'capturing'
)
BEGIN
  SELECT RAISE(ABORT, 'Resolve the payment before canceling this order');
END;

CREATE TRIGGER cancel_edition_hold AFTER UPDATE OF status ON orders
WHEN NEW.status = 'canceled'
BEGIN
  UPDATE edition_checkout_holds SET status = 'released'
  WHERE order_id = NEW.id AND status IN ('held', 'sold');
END;
