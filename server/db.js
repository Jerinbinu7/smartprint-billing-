import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'smartprint.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase() {
  db.exec(`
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
  `);

  seedInitialData();
}

function seedInitialData() {
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (userCount > 0) return;

  // Users
  const insertUser = db.prepare(`
    INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)
  `);
  insertUser.run('Shop Owner', 'owner@smartprint.local', '9876543210', bcrypt.hashSync('admin123', 10), 'owner');
  insertUser.run('Shop Manager', 'manager@smartprint.local', '9876543211', bcrypt.hashSync('manager123', 10), 'manager');
  insertUser.run('Counter Cashier', 'cashier@smartprint.local', '9876543212', bcrypt.hashSync('cashier123', 10), 'cashier');

  // Shop Settings
  const insertSetting = db.prepare('INSERT OR IGNORE INTO shop_settings (key, value) VALUES (?, ?)');
  insertSetting.run('shop_name', 'SmartPrint Stationery & Printing');
  insertSetting.run('shop_address', 'Near College Junction, Main Road');
  insertSetting.run('shop_phone', '+91 98765 43210');
  insertSetting.run('shop_gstin', '');
  insertSetting.run('receipt_footer', 'Thank you for visiting SmartPrint! Visit again.');

  // Categories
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
  const insertCat = db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)');
  for (const [name, desc] of categories) {
    insertCat.run(name, desc);
  }

  // Suppliers
  const insertSup = db.prepare('INSERT INTO suppliers (name, phone, email, address) VALUES (?, ?, ?, ?)');
  insertSup.run('Kerala Paper & Stationery Mart', '9847011223', 'orders@keralapaper.in', 'MG Road, Ernakulam');
  insertSup.run('Kochi Ink & Toner Hub', '9847044556', 'sales@kochiink.in', 'Kaloor, Kochi');
  insertSup.run('Campus Binding Supplies', '9847077889', 'campus@bindingsupply.in', 'Thrissur');

  // Products (prices in paise)
  const products = [
    ['Classmate A4 Notebook 200 Pages', 'NB-CLM-200', '890251900101', 2, 4200, 6000, 48, 10, 'pcs', 1],
    ['Practical Lab Record Book (Hardbound)', 'NB-REC-150', '890251900102', 2, 8500, 12000, 24, 8, 'pcs', 1],
    ['Cello Butterflow Blue Pen', 'PEN-CLL-BLU', '890123400201', 1, 700, 1000, 120, 25, 'pcs', 1],
    ['Reynolds Trimax Gel Pen', 'PEN-REY-TRI', '890123400202', 1, 3800, 5000, 35, 10, 'pcs', 1],
    ['Apsara Platinum Pencils (Box of 10)', 'PNC-APS-10', '890123400203', 1, 4500, 6500, 18, 5, 'box', 1],
    ['JK Copier A4 Paper 75 GSM (500 Sheets)', 'PPR-JK-A4', '890123400301', 4, 24500, 31000, 14, 5, 'ream', 1],
    ['Stick File A4 Clear', 'FIL-STK-A4', '890123400401', 3, 800, 1500, 65, 15, 'pcs', 3],
    ['Two-Ring Binder File', 'FIL-RNG-02', '890123400402', 3, 5500, 8500, 22, 6, 'pcs', 3],
    ['Spiral Coil 12mm (Black)', 'BND-COIL-12', '890123400501', 6, 600, 1500, 80, 20, 'pcs', 3],
    ['Transparent Front Binding Cover A4', 'BND-COV-TRN', '890123400502', 7, 300, 800, 150, 30, 'pcs', 3],
    ['Lamination Pouch A4 (125 Micron)', 'LAM-PCH-A4', '890123400601', 7, 450, 1000, 90, 25, 'pcs', 3],
    ['Kangaro No.10 Stapler', 'ACC-STP-10', '890123400701', 8, 4200, 6500, 12, 4, 'pcs', 1],
    ['Fevistik Glue Stick 15g', 'ACC-GLU-15', '890123400702', 8, 2800, 4000, 3, 8, 'pcs', 1],
    ['Casio fx-991CW Scientific Calculator', 'ACC-CAL-991', '890123400703', 8, 115000, 145000, 4, 3, 'pcs', 1],
    ['Epson 003 Black Ink Bottle 65ml', 'INK-EPS-003B', '890123400801', 5, 32000, 41000, 6, 3, 'bottle', 2],
    ['Highlighter Marker Set (5 Colours)', 'PEN-HLT-05', '890123400204', 1, 7500, 11000, 2, 5, 'pack', 1],
  ];
  const insertProd = db.prepare(`
    INSERT INTO products (name, sku, barcode, category_id, purchase_price_paise, selling_price_paise, current_stock, minimum_stock, unit, supplier_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const p of products) {
    insertProd.run(...p);
  }

  // Quick Services
  const services = [
    ['Photocopy (B/W)', 'Photocopy', 'per_page', 200, '[]'],
    ['B/W Printing', 'Printing', 'per_page', 200, '[]'],
    ['Colour Printing', 'Printing', 'per_page', 1000, '[]'],
    ['Spiral Binding', 'Binding', 'manual', 4000, JSON.stringify([{ productId: 9, qty: 1 }, { productId: 10, qty: 1 }])],
    ['Hard Binding', 'Binding', 'manual', 15000, '[]'],
    ['Lamination (A4)', 'Finishing', 'fixed', 2000, JSON.stringify([{ productId: 11, qty: 1 }])],
    ['Document Scanning', 'Scanning', 'per_page', 1000, '[]'],
    ['Other Custom Service', 'Custom', 'manual', 0, '[]'],
  ];
  const insertSvc = db.prepare(`
    INSERT INTO services (name, category, pricing_type, default_price_paise, material_consumption_json)
    VALUES (?, ?, ?, ?, ?)
  `);
  for (const s of services) {
    insertSvc.run(...s);
  }
}
