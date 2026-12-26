PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  price_kobo INTEGER NOT NULL CHECK(price_kobo >= 0),
  image_url TEXT NOT NULL DEFAULT '',
  stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  delivery_method TEXT NOT NULL,
  delivery_fee_kobo INTEGER NOT NULL DEFAULT 0,
  subtotal_kobo INTEGER NOT NULL,
  total_kobo INTEGER NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'pending_payment',
  order_status TEXT NOT NULL DEFAULT 'new',
  payment_reference TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price_kobo INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS store_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL DEFAULT ''
);

INSERT OR IGNORE INTO store_settings(setting_key, setting_value) VALUES
 ('store_name', 'DHARNA LUXURY'),
 ('bank_name', ''),
 ('account_name', ''),
 ('account_number', ''),
 ('delivery_standard_fee_kobo', '250000'),
 ('delivery_express_fee_kobo', '500000'),
 ('support_phone', ''),
 ('support_email', '');
