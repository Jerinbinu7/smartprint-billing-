import { createClient } from '@libsql/client';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function cleanEnvValue(val) {
  if (!val) return '';
  return String(val).trim().replace(/^['"]+|['"]+$/g, '');
}

const rawTursoUrl = cleanEnvValue(process.env.TURSO_DATABASE_URL);
const tursoUrl = rawTursoUrl.startsWith('libsql://')
  ? rawTursoUrl.replace(/^libsql:\/\//, 'https://')
  : rawTursoUrl;
const tursoAuthToken = cleanEnvValue(process.env.TURSO_AUTH_TOKEN);
const isTurso = Boolean(tursoUrl);

let localDb = null;
let tursoClient = null;
let initPromise = null;

async function getBackend() {
  if (isTurso) {
    if (!tursoClient) {
      tursoClient = createClient({
        url: tursoUrl,
        authToken: tursoAuthToken || undefined,
      });
    }
    return { type: 'turso', client: tursoClient };
  }

  if (!localDb) {
    if (process.env.VERCEL) {
      throw new Error('TURSO_DATABASE_URL is not configured in Vercel Environment Variables.');
    }
    const { DatabaseSync } = await import('node:sqlite');
    const dataDir = path.join(__dirname, '..', 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    localDb = new DatabaseSync(path.join(dataDir, 'smartprint.db'));
    localDb.exec('PRAGMA journal_mode = WAL;');
    localDb.exec('PRAGMA foreign_keys = ON;');
  }
  return { type: 'local', client: localDb };
}

function normalizeRow(row) {
  if (!row) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = typeof v === 'bigint' ? Number(v) : v;
  }
  return out;
}

function makeTxWrapper(backend) {
  if (backend.type === 'local') {
    const c = backend.client;
    return {
      async get(sql, ...params) {
        return normalizeRow(c.prepare(sql).get(...params));
      },
      async all(sql, ...params) {
        return c.prepare(sql).all(...params).map(normalizeRow);
      },
      async run(sql, ...params) {
        const info = c.prepare(sql).run(...params);
        return {
          lastInsertRowid: Number(info.lastInsertRowid ?? 0),
          changes: Number(info.changes ?? 0),
        };
      },
      async exec(sql) {
        c.exec(sql);
      },
    };
  }

  const tx = backend.tx;
  return {
    async get(sql, ...params) {
      const res = await tx.execute({ sql, args: params });
      return normalizeRow(res.rows[0]);
    },
    async all(sql, ...params) {
      const res = await tx.execute({ sql, args: params });
      return res.rows.map(normalizeRow);
    },
    async run(sql, ...params) {
      const res = await tx.execute({ sql, args: params });
      return {
        lastInsertRowid: Number(res.lastInsertRowid ?? 0),
        changes: Number(res.rowsAffected ?? 0),
      };
    },
    async exec(sql) {
      const statements = sql
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const stmt of statements) {
        await tx.execute(stmt);
      }
    },
  };
}

export const db = {
  async get(sql, ...params) {
    const b = await getBackend();
    if (b.type === 'local') {
      return normalizeRow(b.client.prepare(sql).get(...params));
    }
    const res = await b.client.execute({ sql, args: params });
    return normalizeRow(res.rows[0]);
  },

  async all(sql, ...params) {
    const b = await getBackend();
    if (b.type === 'local') {
      return b.client.prepare(sql).all(...params).map(normalizeRow);
    }
    const res = await b.client.execute({ sql, args: params });
    return res.rows.map(normalizeRow);
  },

  async run(sql, ...params) {
    const b = await getBackend();
    if (b.type === 'local') {
      const info = b.client.prepare(sql).run(...params);
      return {
        lastInsertRowid: Number(info.lastInsertRowid ?? 0),
        changes: Number(info.changes ?? 0),
      };
    }
    const res = await b.client.execute({ sql, args: params });
    return {
      lastInsertRowid: Number(res.lastInsertRowid ?? 0),
      changes: Number(res.rowsAffected ?? 0),
    };
  },

  async exec(sql) {
    const b = await getBackend();
    if (b.type === 'local') {
      b.client.exec(sql);
      return;
    }
    // Split multi-statement SQL into individual execute calls for Turso HTTP compatibility
    const statements = sql
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await b.client.execute(stmt);
    }
  },

  async transaction(fn) {
    const b = await getBackend();
    if (b.type === 'local') {
      b.client.exec('BEGIN');
      try {
        const result = await fn(makeTxWrapper({ type: 'local', client: b.client }));
        b.client.exec('COMMIT');
        return result;
      } catch (err) {
        b.client.exec('ROLLBACK');
        throw err;
      }
    }

    const tx = await b.client.transaction('write');
    try {
      const result = await fn(makeTxWrapper({ type: 'turso', tx }));
      await tx.commit();
      return result;
    } catch (err) {
      await tx.rollback();
      throw err;
    }
  },
};

export async function initDatabase() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        phone TEXT,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'cashier', 'printing_staff')),
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        description TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS suppliers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT DEFAULT '',
        email TEXT DEFAULT '',
        address TEXT DEFAULT '',
        gstin TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        sku TEXT UNIQUE NOT NULL,
        barcode TEXT DEFAULT '',
        category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
        purchase_price_paise INTEGER NOT NULL DEFAULT 0,
        selling_price_paise INTEGER NOT NULL DEFAULT 0,
        current_stock INTEGER NOT NULL DEFAULT 0,
        minimum_stock INTEGER NOT NULL DEFAULT 5,
        unit TEXT NOT NULL DEFAULT 'pcs',
        supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS services (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Printing',
        pricing_type TEXT NOT NULL DEFAULT 'manual' CHECK (pricing_type IN ('fixed', 'manual', 'per_page', 'per_copy', 'custom')),
        default_price_paise INTEGER NOT NULL DEFAULT 0,
        material_consumption_json TEXT DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS sales (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        invoice_number TEXT UNIQUE NOT NULL,
        customer_name TEXT DEFAULT '',
        customer_phone TEXT DEFAULT '',
        sale_type TEXT NOT NULL DEFAULT 'pos' CHECK (sale_type IN ('pos', 'quick_service', 'mixed')),
        subtotal_paise INTEGER NOT NULL DEFAULT 0,
        discount_paise INTEGER NOT NULL DEFAULT 0,
        total_paise INTEGER NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'upi', 'card', 'online', 'pending')),
        payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'pending', 'refunded')),
        notes TEXT DEFAULT '',
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS sale_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        item_type TEXT NOT NULL CHECK (item_type IN ('product', 'service')),
        product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
        service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
        item_name TEXT NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 1,
        unit_price_paise INTEGER NOT NULL DEFAULT 0,
        cost_price_paise INTEGER NOT NULL DEFAULT 0,
        discount_paise INTEGER NOT NULL DEFAULT 0,
        total_paise INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
        invoice_ref TEXT DEFAULT '',
        total_paise INTEGER NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL DEFAULT 'cash',
        notes TEXT DEFAULT '',
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS purchase_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL,
        unit_cost_paise INTEGER NOT NULL,
        total_paise INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS stock_movements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        movement_type TEXT NOT NULL CHECK (movement_type IN ('sale', 'purchase', 'adjustment_add', 'adjustment_reduce', 'damaged', 'service_consumption', 'refund_return')),
        quantity INTEGER NOT NULL,
        reference_type TEXT DEFAULT '',
        reference_id INTEGER,
        previous_stock INTEGER NOT NULL,
        new_stock INTEGER NOT NULL,
        note TEXT DEFAULT '',
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL CHECK (category IN ('purchase', 'operating', 'electricity', 'staff', 'supplier_payment', 'other')),
        title TEXT NOT NULL,
        amount_paise INTEGER NOT NULL,
        payment_method TEXT NOT NULL DEFAULT 'cash',
        expense_date TEXT NOT NULL DEFAULT (date('now', 'localtime')),
        notes TEXT DEFAULT '',
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS shop_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS print_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_number TEXT UNIQUE NOT NULL,
        student_name TEXT NOT NULL,
        classroom TEXT DEFAULT '',
        roll_number TEXT DEFAULT '',
        student_phone TEXT DEFAULT '',
        original_filename TEXT NOT NULL,
        stored_filename TEXT NOT NULL,
        mime_type TEXT DEFAULT '',
        file_size_bytes INTEGER NOT NULL DEFAULT 0,
        page_count INTEGER NOT NULL DEFAULT 1,
        copies INTEGER NOT NULL DEFAULT 1,
        print_service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
        print_service_name TEXT NOT NULL DEFAULT 'B/W Printing',
        print_unit_price_paise INTEGER NOT NULL DEFAULT 0,
        sides TEXT NOT NULL DEFAULT 'single' CHECK (sides IN ('single', 'double')),
        binding_service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
        binding_service_name TEXT DEFAULT '',
        binding_price_paise INTEGER NOT NULL DEFAULT 0,
        total_paise INTEGER NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL DEFAULT 'online',
        payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'pending', 'refunded')),
        payment_ref TEXT DEFAULT '',
        order_status TEXT NOT NULL DEFAULT 'queued' CHECK (order_status IN ('queued', 'printing', 'ready', 'completed', 'cancelled')),
        notes TEXT DEFAULT '',
        sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );
    `);

    try {
      const cols = await db.all('PRAGMA table_info(sale_items)');
      if (!cols.some((c) => c.name === 'cost_price_paise')) {
        await db.run('ALTER TABLE sale_items ADD COLUMN cost_price_paise INTEGER NOT NULL DEFAULT 0');
      }
    } catch {
      // Ignore if column already exists or PRAGMA unsupported
    }

    await seedFreshShopDefaults();
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

async function seedFreshShopDefaults() {
  const row = await db.get('SELECT COUNT(*) AS cnt FROM users');
  if ((row?.cnt || 0) > 0) return;

  await db.run(
    'INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)',
    'Shop Owner',
    'owner@smartprint.local',
    '',
    bcrypt.hashSync('admin123', 10),
    'owner'
  );

  const settingsDefaults = [
    ['shop_name', 'SmartPrint Stationery & Printing'],
    ['shop_address', ''],
    ['shop_phone', ''],
    ['shop_gstin', ''],
    ['receipt_footer', 'Thank you for visiting! Visit again.'],
    ['shop_upi_id', ''],
    ['shop_upi_name', 'SmartPrint Stationery & Printing'],
  ];
  for (const [k, v] of settingsDefaults) {
    await db.run('INSERT OR IGNORE INTO shop_settings (key, value) VALUES (?, ?)', k, v);
  }

  const categories = [
    ['Pens & Pencils', 'Ball pens, gel pens, pencils, markers'],
    ['Notebooks & Record Books', 'Ruled notebooks, lab records, practical books'],
    ['Files & Folders', 'Stick files, ring binders, document folders'],
    ['Paper Products', 'A4 reams, chart papers, sticky notes'],
    ['Printer Ink & Toner', 'Ink bottles, cartridges, laser toners'],
    ['Spiral Coils & Binding', 'Spiral coils, hard binding boards, cloth'],
    ['Lamination & Covers', 'Lamination pouches, transparent covers'],
    ['Stationery Accessories', 'Staplers, glue, scissors, calculators'],
  ];
  for (const [name, desc] of categories) {
    await db.run('INSERT OR IGNORE INTO categories (name, description) VALUES (?, ?)', name, desc);
  }

  const services = [
    ['Photocopy (B/W)', 'Photocopy', 'per_page', 200, '[]'],
    ['B/W Printing', 'Printing', 'per_page', 200, '[]'],
    ['Colour Printing', 'Printing', 'per_page', 1000, '[]'],
    ['Spiral Binding', 'Binding', 'manual', 4000, '[]'],
    ['Hard Binding', 'Binding', 'manual', 15000, '[]'],
    ['Lamination (A4)', 'Finishing', 'fixed', 2000, '[]'],
    ['Document Scanning', 'Scanning', 'per_page', 1000, '[]'],
    ['Other Custom Service', 'Custom', 'manual', 0, '[]'],
  ];
  for (const s of services) {
    await db.run(
      'INSERT INTO services (name, category, pricing_type, default_price_paise, material_consumption_json) VALUES (?, ?, ?, ?, ?)',
      ...s
    );
  }
}

export async function resetShopTransactionData() {
  await db.transaction(async (tx) => {
    await tx.exec(`
      DELETE FROM print_orders;
      DELETE FROM sale_items;
      DELETE FROM sales;
      DELETE FROM purchase_items;
      DELETE FROM purchases;
      DELETE FROM stock_movements;
      DELETE FROM expenses;
      DELETE FROM products;
      DELETE FROM suppliers;
    `);
  });
}
