-- ============================================================
-- 071_catalog_products_and_orders.sql
--
-- Support for synced Meta catalog products and structured
-- WhatsApp catalog orders:
--
--   1. products — read-only local cache synced from the website
--      CSV feed, matched by retailer_id when orders arrive.
--      Meta remains the source of truth; clients can only
--      SELECT, and the server sync route writes using the
--      service-role key.
--
--   2. orders — structured order records created by the inbound
--      WhatsApp webhook when a customer submits a catalog order.
--      Account-scoped with RLS: any member can read, agent+ can
--      update order status, and only service-role inserts.
--
--   3. messages.order_payload — nullable JSONB snapshot on the
--      inbound message row so chat bubbles can render a rich
--      order card without changing messages.content_type CHECK
--      constraints.
--
--   4. Explicit API grants (matching 064_explicit_api_grants.sql).
--
-- Idempotent — safe to run multiple times in Supabase SQL Editor.
-- ============================================================

-- 1. Products cache -------------------------------------------
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  retailer_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  price NUMERIC(12, 2),
  sale_price NUMERIC(12, 2),
  currency TEXT NOT NULL DEFAULT 'INR',
  availability TEXT,
  image_url TEXT,
  product_url TEXT,
  category TEXT,
  brand TEXT,
  item_group_id TEXT,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, retailer_id)
);

CREATE INDEX IF NOT EXISTS idx_products_account_category
  ON products(account_id, category);

CREATE INDEX IF NOT EXISTS idx_products_account_synced_at
  ON products(account_id, synced_at DESC);

ALTER TABLE products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS products_select ON products;
CREATE POLICY products_select ON products FOR SELECT
  USING (is_account_member(account_id));

DROP TRIGGER IF EXISTS set_updated_at ON products;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 2. Structured orders ----------------------------------------
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  message_row_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  whatsapp_message_id TEXT NOT NULL,
  catalog_id TEXT,
  customer_note TEXT,
  currency TEXT NOT NULL DEFAULT 'INR',
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'confirmed', 'dispatched', 'delivered', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, whatsapp_message_id)
);

CREATE INDEX IF NOT EXISTS idx_orders_account_created_at
  ON orders(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_account_status
  ON orders(account_id, status);

CREATE INDEX IF NOT EXISTS idx_orders_conversation
  ON orders(conversation_id);

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS orders_select ON orders;
DROP POLICY IF EXISTS orders_update ON orders;
CREATE POLICY orders_select ON orders FOR SELECT
  USING (is_account_member(account_id));
CREATE POLICY orders_update ON orders FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON orders;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 3. Structured order snapshot on messages --------------------
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS order_payload JSONB;

COMMENT ON COLUMN messages.order_payload IS
  'Structured WhatsApp catalog order snapshot (catalog_id, currency, '
  'total_amount, customer_note, enriched items array). NULL for '
  'non-order messages and legacy text-only order rows.';

-- 4. Explicit API grants (consistent with 064_explicit_api_grants.sql)
REVOKE ALL ON TABLE products FROM anon, authenticated;
GRANT SELECT ON TABLE products TO authenticated;
GRANT ALL ON TABLE products TO service_role;

REVOKE ALL ON TABLE orders FROM anon, authenticated;
GRANT SELECT, UPDATE ON TABLE orders TO authenticated;
GRANT ALL ON TABLE orders TO service_role;
