import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();

const productSchema = z.object({
  name: z.string().min(1, 'Product name is required'),
  sku: z.string().min(1, 'SKU is required'),
  barcode: z.string().optional().default(''),
  category_id: z.number().int().positive().nullable().optional(),
  purchase_price_paise: z.number().int().min(0),
  selling_price_paise: z.number().int().min(0),
  current_stock: z.number().int().min(0).default(0),
  minimum_stock: z.number().int().min(0).default(5),
  unit: z.string().min(1).default('pcs'),
  supplier_id: z.number().int().positive().nullable().optional(),
  is_active: z.number().int().min(0).max(1).optional().default(1),
});

router.get('/products', authenticate, (req, res) => {
  const { search = '', category_id, low_stock, active_only } = req.query;
  const conditions = [];
  const params = [];

  if (search) {
    conditions.push('(p.name LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ?)');
    const q = `%${search.trim()}%`;
    params.push(q, q, q);
  }
  if (category_id) {
    conditions.push('p.category_id = ?');
    params.push(Number(category_id));
  }
  if (low_stock === '1' || low_stock === 'true') {
    conditions.push('p.current_stock <= p.minimum_stock');
  }
  if (active_only === '1' || active_only === 'true') {
    conditions.push('p.is_active = 1');
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const products = db.prepare(`
    SELECT p.*, c.name AS category_name, s.name AS supplier_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    ${whereClause}
    ORDER BY p.name ASC
  `).all(...params);

  return res.json({ products });
});

router.get('/products/:id', authenticate, (req, res) => {
  const product = db.prepare(`
    SELECT p.*, c.name AS category_name, s.name AS supplier_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    WHERE p.id = ?
  `).get(Number(req.params.id));

  if (!product) return res.status(404).json({ error: 'Product not found' });
  return res.json({ product });
});

router.post('/products', authenticate, requireRole('owner', 'manager'), (req, res) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product data' });
  }
  const d = parsed.data;
  const existingSku = db.prepare('SELECT id FROM products WHERE sku = ?').get(d.sku.trim());
  if (existingSku) return res.status(409).json({ error: 'SKU already exists' });

  const info = db.prepare(`
    INSERT INTO products (name, sku, barcode, category_id, purchase_price_paise, selling_price_paise, current_stock, minimum_stock, unit, supplier_id, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    d.name.trim(),
    d.sku.trim(),
    d.barcode.trim(),
    d.category_id ?? null,
    d.purchase_price_paise,
    d.selling_price_paise,
    d.current_stock,
    d.minimum_stock,
    d.unit.trim(),
    d.supplier_id ?? null,
    d.is_active
  );

  if (d.current_stock > 0) {
    db.prepare(`
      INSERT INTO stock_movements (product_id, movement_type, quantity, reference_type, reference_id, previous_stock, new_stock, note, created_by)
      VALUES (?, 'adjustment_add', ?, 'initial_stock', ?, 0, ?, 'Opening stock on product creation', ?)
    `).run(info.lastInsertRowid, d.current_stock, info.lastInsertRowid, d.current_stock, req.user.id);
  }

  const product = db.prepare(`
    SELECT p.*, c.name AS category_name, s.name AS supplier_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    WHERE p.id = ?
  `).get(info.lastInsertRowid);

  return res.status(201).json({ product });
});

router.put('/products/:id', authenticate, requireRole('owner', 'manager'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Product not found' });

  const parsed = productSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product data' });
  }
  const d = parsed.data;
  if (d.sku && d.sku.trim() !== existing.sku) {
    const dup = db.prepare('SELECT id FROM products WHERE sku = ? AND id != ?').get(d.sku.trim(), id);
    if (dup) return res.status(409).json({ error: 'SKU already exists' });
  }

  db.prepare(`
    UPDATE products SET
      name = COALESCE(?, name),
      sku = COALESCE(?, sku),
      barcode = COALESCE(?, barcode),
      category_id = ?,
      purchase_price_paise = COALESCE(?, purchase_price_paise),
      selling_price_paise = COALESCE(?, selling_price_paise),
      minimum_stock = COALESCE(?, minimum_stock),
      unit = COALESCE(?, unit),
      supplier_id = ?,
      is_active = COALESCE(?, is_active),
      updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    d.name?.trim() ?? null,
    d.sku?.trim() ?? null,
    d.barcode?.trim() ?? null,
    d.category_id !== undefined ? d.category_id : existing.category_id,
    d.purchase_price_paise ?? null,
    d.selling_price_paise ?? null,
    d.minimum_stock ?? null,
    d.unit?.trim() ?? null,
    d.supplier_id !== undefined ? d.supplier_id : existing.supplier_id,
    d.is_active ?? null,
    id
  );

  const product = db.prepare(`
    SELECT p.*, c.name AS category_name, s.name AS supplier_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    WHERE p.id = ?
  `).get(id);

  return res.json({ product });
});

router.delete('/products/:id', authenticate, requireRole('owner', 'manager'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Product not found' });

  db.prepare("UPDATE products SET is_active = 0, updated_at = datetime('now', 'localtime') WHERE id = ?").run(id);
  return res.json({ success: true });
});

// Categories
router.get('/categories', authenticate, (req, res) => {
  const categories = db.prepare('SELECT * FROM categories ORDER BY name ASC').all();
  return res.json({ categories });
});

router.post('/categories', authenticate, requireRole('owner', 'manager'), (req, res) => {
  const { name, description = '' } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Category name is required' });
  const existing = db.prepare('SELECT id FROM categories WHERE name = ?').get(name.trim());
  if (existing) return res.status(409).json({ error: 'Category already exists' });

  const info = db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)').run(name.trim(), description.trim());
  const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid);
  return res.status(201).json({ category });
});

// Suppliers
router.get('/suppliers', authenticate, (req, res) => {
  const suppliers = db.prepare('SELECT * FROM suppliers ORDER BY name ASC').all();
  return res.json({ suppliers });
});

router.post('/suppliers', authenticate, requireRole('owner', 'manager'), (req, res) => {
  const { name, phone = '', email = '', address = '', gstin = '', notes = '' } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Supplier name is required' });
  const info = db.prepare(
    'INSERT INTO suppliers (name, phone, email, address, gstin, notes) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(name.trim(), phone.trim(), email.trim(), address.trim(), gstin.trim(), notes.trim());
  const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(info.lastInsertRowid);
  return res.status(201).json({ supplier });
});

router.put('/suppliers/:id', authenticate, requireRole('owner', 'manager'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Supplier not found' });
  const { name, phone, email, address, gstin, notes } = req.body;
  db.prepare(`
    UPDATE suppliers SET
      name = COALESCE(?, name),
      phone = COALESCE(?, phone),
      email = COALESCE(?, email),
      address = COALESCE(?, address),
      gstin = COALESCE(?, gstin),
      notes = COALESCE(?, notes)
    WHERE id = ?
  `).run(name ?? null, phone ?? null, email ?? null, address ?? null, gstin ?? null, notes ?? null, id);
  const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
  return res.json({ supplier });
});

export default router;
