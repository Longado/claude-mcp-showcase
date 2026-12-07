/**
 * Creates data/shop.db: a fictional coffee-supply wholesaler ("Driftwood Coffee Supply")
 * selling to cafés, offices and restaurants. ~60 customers, ~450 orders over the
 * last 6 months, dated relative to today so "last month" always has data.
 *
 * Every name, company and email is made up (emails use the reserved .example domain).
 *
 *   node scripts/seed.ts [path]
 */
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE customers (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,             -- contact person
  company    TEXT NOT NULL,
  email      TEXT NOT NULL,
  country    TEXT NOT NULL,
  segment    TEXT NOT NULL,             -- Cafe | Office | Restaurant | Retail
  created_at TEXT NOT NULL              -- 'YYYY-MM-DD HH:MM:SS' UTC
);
CREATE TABLE products (
  id         INTEGER PRIMARY KEY,
  sku        TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  category   TEXT NOT NULL,
  unit_price REAL NOT NULL              -- USD list price
);
CREATE TABLE orders (
  id          INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  ordered_at  TEXT NOT NULL,            -- 'YYYY-MM-DD HH:MM:SS' UTC
  status      TEXT NOT NULL,            -- paid | shipped | delivered | cancelled | refunded
  channel     TEXT NOT NULL             -- web | phone | sales_rep
);
CREATE TABLE order_items (
  id         INTEGER PRIMARY KEY,
  order_id   INTEGER NOT NULL REFERENCES orders(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity   INTEGER NOT NULL,
  unit_price REAL NOT NULL              -- price actually charged (after discount)
);
CREATE INDEX orders_customer ON orders(customer_id);
CREATE INDEX orders_date ON orders(ordered_at);
CREATE INDEX items_order ON order_items(order_id);
`;

// [sku, name, category, price]
const PRODUCTS: [string, string, string, number][] = [
  ['BEAN-HOUSE-5', 'House Espresso Blend, 5 kg', 'Coffee Beans', 92],
  ['BEAN-HOUSE-1', 'House Espresso Blend, 1 kg', 'Coffee Beans', 21],
  ['BEAN-ETH-1', 'Ethiopia Yirgacheffe, 1 kg', 'Coffee Beans', 29],
  ['BEAN-COL-1', 'Colombia Huila, 1 kg', 'Coffee Beans', 25],
  ['BEAN-DECAF-1', 'Swiss Water Decaf, 1 kg', 'Coffee Beans', 27],
  ['BEAN-COLD-5', 'Cold Brew Coarse Grind, 5 kg', 'Coffee Beans', 84],
  ['TEA-EG-100', 'Earl Grey, 100 bags', 'Tea', 14],
  ['TEA-GRN-100', 'Sencha Green Tea, 100 bags', 'Tea', 16],
  ['TEA-CHAI-1', 'Masala Chai Concentrate, 1 L', 'Tea', 11],
  ['MILK-OAT-12', 'Barista Oat Milk, 12 x 1 L', 'Milk & Syrups', 34],
  ['MILK-ALM-12', 'Barista Almond Milk, 12 x 1 L', 'Milk & Syrups', 36],
  ['SYR-VAN-6', 'Vanilla Syrup, 6 x 750 ml', 'Milk & Syrups', 39],
  ['SYR-CAR-6', 'Caramel Syrup, 6 x 750 ml', 'Milk & Syrups', 39],
  ['CUP-8-1000', 'Compostable Cups 8 oz, 1000 ct', 'Cups & Packaging', 68],
  ['CUP-12-1000', 'Compostable Cups 12 oz, 1000 ct', 'Cups & Packaging', 79],
  ['LID-1000', 'Sip Lids, 1000 ct', 'Cups & Packaging', 31],
  ['BAG-RETAIL-250', 'Retail Coffee Bags 250 g, 500 ct', 'Cups & Packaging', 58],
  ['EQ-GRIND-PRO', 'Burr Grinder Pro 64', 'Equipment', 1290],
  ['EQ-ESP-2G', 'Two-Group Espresso Machine', 'Equipment', 6450],
  ['EQ-BREW-BATCH', 'Batch Brewer 2 L', 'Equipment', 890],
  ['EQ-KETTLE', 'Gooseneck Kettle', 'Equipment', 79],
  ['EQ-SCALE', 'Barista Scale', 'Equipment', 119],
  ['SVC-CLEAN', 'Machine Cleaning Tablets, 100 ct', 'Service & Care', 24],
  ['SVC-SERVICE', 'Espresso Machine Service Visit', 'Service & Care', 240],
];

// What each segment tends to buy: category -> relative weight
const TASTE: Record<string, Record<string, number>> = {
  Cafe: { 'Coffee Beans': 10, 'Milk & Syrups': 6, 'Cups & Packaging': 6, Tea: 2, Equipment: 0.6, 'Service & Care': 1.2 },
  Office: { 'Coffee Beans': 8, Tea: 5, 'Milk & Syrups': 3, 'Cups & Packaging': 2, Equipment: 0.5, 'Service & Care': 0.8 },
  Restaurant: { 'Coffee Beans': 8, 'Milk & Syrups': 3, Tea: 3, 'Cups & Packaging': 1, Equipment: 0.4, 'Service & Care': 0.8 },
  Retail: { 'Coffee Beans': 10, 'Cups & Packaging': 5, Tea: 3, 'Milk & Syrups': 1, Equipment: 0.2, 'Service & Care': 0.2 },
};

const FIRST = ['Ava', 'Ben', 'Chloe', 'Diego', 'Elena', 'Felix', 'Grace', 'Hugo', 'Iris', 'Jonas', 'Kira', 'Leo', 'Maya', 'Nico', 'Olivia', 'Priya', 'Quinn', 'Rosa', 'Sam', 'Tara', 'Umar', 'Vera', 'Wes', 'Yara', 'Zane'];
const LAST = ['Abbott', 'Brennan', 'Castillo', 'Dunmore', 'Eklund', 'Farrow', 'Galloway', 'Hartley', 'Ishikawa', 'Jansen', 'Kowalski', 'Lindqvist', 'Moreau', 'Novak', 'Okafor', 'Pellegrini', 'Quarles', 'Rasmussen', 'Sato', 'Thorne', 'Ubeda', 'Varga', 'Whitlock', 'Yilmaz', 'Zeller'];
const PLACE = ['Copperleaf', 'Harbor Lane', 'Juniper', 'Blue Heron', 'Saltmarsh', 'Foxglove', 'Ironbridge', 'Little Pine', 'Marigold', 'North Quay', 'Oakhaven', 'Pebble Street', 'Quillfeather', 'Riverbend', 'Sundial', 'Tidewater', 'Umber', 'Velvet Fig', 'Willowmere', 'Yellowtail'];
const KIND: Record<string, string[]> = {
  Cafe: ['Café', 'Coffee House', 'Espresso Bar', 'Roasters & Café'],
  Office: ['Studios', 'Architects', 'Legal LLP', 'Software', 'Coworking'],
  Restaurant: ['Bistro', 'Kitchen', 'Brasserie', 'Trattoria'],
  Retail: ['Market', 'Grocers', 'Deli', 'General Store'],
};
const COUNTRIES = ['United States', 'United States', 'United States', 'Canada', 'United Kingdom', 'Germany', 'Netherlands', 'Australia'];
const SEGMENTS = ['Cafe', 'Cafe', 'Cafe', 'Office', 'Office', 'Restaurant', 'Retail'];

/** Small deterministic PRNG so every run produces the same shop (relative to today). */
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seed(file: string, now = new Date()): { customers: number; orders: number; items: number } {
  const rand = mulberry32(20261207);
  const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
  const weighted = <T>(entries: [T, number][]): T => {
    let r = rand() * entries.reduce((s, [, w]) => s + w, 0);
    for (const [v, w] of entries) if ((r -= w) <= 0) return v;
    return entries[entries.length - 1][0];
  };
  const sqlTime = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

  mkdirSync(path.dirname(file), { recursive: true });
  rmSync(file, { force: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  db.exec('BEGIN');

  const insertProduct = db.prepare('INSERT INTO products (id, sku, name, category, unit_price) VALUES (?, ?, ?, ?, ?)');
  PRODUCTS.forEach(([sku, name, category, price], i) => insertProduct.run(i + 1, sku, name, category, price));

  // Customers, with a long-tail "size" so a few accounts dominate revenue (like real B2B sales).
  const insertCustomer = db.prepare('INSERT INTO customers (id, name, company, email, country, segment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const customers: { id: number; segment: string; size: number }[] = [];
  const usedCompanies = new Set<string>();
  const dayMs = 86_400_000;
  for (let id = 1; id <= 60; id++) {
    const segment = pick(SEGMENTS);
    let company: string;
    do company = `${pick(PLACE)} ${pick(KIND[segment])}`; while (usedCompanies.has(company));
    usedCompanies.add(company);
    const first = pick(FIRST);
    const last = pick(LAST);
    const domain = company.toLowerCase().replace(/[^a-z]+/g, '');
    const created = new Date(now.getTime() - (200 + rand() * 700) * dayMs);
    insertCustomer.run(id, `${first} ${last}`, company, `${first.toLowerCase()}.${last.toLowerCase()}@${domain}.example`, pick(COUNTRIES), segment, sqlTime(created));
    customers.push({ id, segment, size: 1 / Math.pow(id, 0.85) * (0.6 + rand() * 0.8) });
  }

  const insertOrder = db.prepare('INSERT INTO orders (id, customer_id, ordered_at, status, channel) VALUES (?, ?, ?, ?, ?)');
  const insertItem = db.prepare('INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (?, ?, ?, ?)');
  const byCategory = new Map<string, number[]>();
  PRODUCTS.forEach(([, , cat], i) => byCategory.set(cat, [...(byCategory.get(cat) ?? []), i + 1]));

  const ORDERS = 450;
  const spanDays = 183;
  let items = 0;
  for (let id = 1; id <= ORDERS; id++) {
    // Slight growth: more orders in recent months.
    const ageDays = spanDays * (1 - Math.sqrt(rand()));
    const at = new Date(now.getTime() - ageDays * dayMs);
    at.setUTCHours(8 + Math.floor(rand() * 10), Math.floor(rand() * 60), Math.floor(rand() * 60));
    if (at > now) at.setTime(now.getTime() - rand() * 3_600_000);
    const customer = weighted(customers.map((c) => [c, c.size] as [typeof c, number]));
    const r = rand();
    const status = r < 0.05 ? 'cancelled' : r < 0.08 ? 'refunded'
      : ageDays < 2 ? 'paid' : ageDays < 6 ? 'shipped' : 'delivered';
    insertOrder.run(id, customer.id, sqlTime(at), status, weighted([['web', 6], ['phone', 2], ['sales_rep', 2]]));

    const lines = 1 + Math.floor(rand() * 4);
    const used = new Set<number>();
    for (let l = 0; l < lines; l++) {
      const category = weighted(Object.entries(TASTE[customer.segment]));
      const productId = pick(byCategory.get(category)!);
      if (used.has(productId)) continue;
      used.add(productId);
      const price = PRODUCTS[productId - 1][3];
      const qty = price > 500 ? 1 : price > 60 ? 1 + Math.floor(rand() * 4) : 2 + Math.floor(rand() * 10);
      const discount = customer.size > 0.3 ? 0.9 : 1; // bigger accounts get 10% off
      insertItem.run(id, productId, qty, Math.round(price * discount * 100) / 100);
      items++;
    }
  }

  db.exec('COMMIT');
  db.close();
  return { customers: customers.length, orders: ORDERS, items };
}

if (import.meta.main) {
  const file = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '..', 'data', 'shop.db'));
  const counts = seed(file);
  console.log(`Created ${path.relative(process.cwd(), file) || file}: ${counts.customers} customers, ${PRODUCTS.length} products, ${counts.orders} orders, ${counts.items} order lines.`);
}
