import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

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

router.get('/products', authenticate, wrap(async (req, res) => {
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
  const products = await db.all(
    `SELECT p.*, c.name AS category_name, s.name AS supplier_name
     FROM products p
     LEFT JOIN categories c ON p.category_id = c.id
     LEFT JOIN suppliers s ON p.supplier_id = s.id
     ${whereClause}
     ORDER BY p.name ASC`,
    ...params
  );

  return res.json({ products });
}));

router.get('/products/:id', authenticate, wrap(async (req, res) => {
  const product = await db.get(
    `SELECT p.*, c.name AS category_name, s.name AS supplier_name
     FROM products p
     LEFT JOIN categories c ON p.category_id = c.id
     LEFT JOIN suppliers s ON p.supplier_id = s.id
     WHERE p.id = ?`,
    Number(req.params.id)
  );

  if (!product) return res.status(404).json({ error: 'Product not found' });
  return res.json({ product });
}));

router.post('/products', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product data' });
  }
  const d = parsed.data;
  const existingSku = await db.get('SELECT id FROM products WHERE sku = ?', d.sku.trim());
  if (existingSku) return res.status(409).json({ error: 'SKU already exists' });

  const info = await db.run(
    `INSERT INTO products (name, sku, barcode, category_id, purchase_price_paise, selling_price_paise, current_stock, minimum_stock, unit, supplier_id, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    await db.run(
      `INSERT INTO stock_movements (product_id, movement_type, quantity, reference_type, reference_id, previous_stock, new_stock, note, created_by)
       VALUES (?, 'adjustment_add', ?, 'initial_stock', ?, 0, ?, 'Opening stock on product creation', ?)`,
      info.lastInsertRowid,
      d.current_stock,
      info.lastInsertRowid,
      d.current_stock,
      req.user.id
    );
  }

  const product = await db.get(
    `SELECT p.*, c.name AS category_name, s.name AS supplier_name
     FROM products p
     LEFT JOIN categories c ON p.category_id = c.id
     LEFT JOIN suppliers s ON p.supplier_id = s.id
     WHERE p.id = ?`,
    info.lastInsertRowid
  );

  return res.status(201).json({ product });
}));

router.put('/products/:id', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await db.get('SELECT * FROM products WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Product not found' });

  const parsed = productSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product data' });
  }
  const d = parsed.data;
  if (d.sku && d.sku.trim() !== existing.sku) {
    const dup = await db.get('SELECT id FROM products WHERE sku = ? AND id != ?', d.sku.trim(), id);
    if (dup) return res.status(409).json({ error: 'SKU already exists' });
  }

  await db.run(
    `UPDATE products SET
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
    WHERE id = ?`,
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

  const product = await db.get(
    `SELECT p.*, c.name AS category_name, s.name AS supplier_name
     FROM products p
     LEFT JOIN categories c ON p.category_id = c.id
     LEFT JOIN suppliers s ON p.supplier_id = s.id
     WHERE p.id = ?`,
    id
  );

  return res.json({ product });
}));

router.delete('/products/:id', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await db.get('SELECT id FROM products WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Product not found' });

  await db.run("UPDATE products SET is_active = 0, updated_at = datetime('now', 'localtime') WHERE id = ?", id);
  return res.json({ success: true });
}));

// Categories
router.get('/categories', authenticate, wrap(async (_req, res) => {
  const categories = await db.all('SELECT * FROM categories ORDER BY name ASC');
  return res.json({ categories });
}));

router.post('/categories', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const { name, description = '' } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Category name is required' });
  const existing = await db.get('SELECT id FROM categories WHERE name = ?', name.trim());
  if (existing) return res.status(409).json({ error: 'Category already exists' });

  const info = await db.run('INSERT INTO categories (name, description) VALUES (?, ?)', name.trim(), description.trim());
  const category = await db.get('SELECT * FROM categories WHERE id = ?', info.lastInsertRowid);
  return res.status(201).json({ category });
}));

// Suppliers
router.get('/suppliers', authenticate, wrap(async (_req, res) => {
  const suppliers = await db.all('SELECT * FROM suppliers ORDER BY name ASC');
  return res.json({ suppliers });
}));

router.post('/suppliers', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const { name, phone = '', email = '', address = '', gstin = '', notes = '' } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Supplier name is required' });
  const info = await db.run(
    'INSERT INTO suppliers (name, phone, email, address, gstin, notes) VALUES (?, ?, ?, ?, ?, ?)',
    name.trim(),
    phone.trim(),
    email.trim(),
    address.trim(),
    gstin.trim(),
    notes.trim()
  );
  const supplier = await db.get('SELECT * FROM suppliers WHERE id = ?', info.lastInsertRowid);
  return res.status(201).json({ supplier });
}));

router.put('/suppliers/:id', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await db.get('SELECT * FROM suppliers WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Supplier not found' });
  const { name, phone, email, address, gstin, notes } = req.body;
  await db.run(
    `UPDATE suppliers SET
      name = COALESCE(?, name),
      phone = COALESCE(?, phone),
      email = COALESCE(?, email),
      address = COALESCE(?, address),
      gstin = COALESCE(?, gstin),
      notes = COALESCE(?, notes)
    WHERE id = ?`,
    name ?? null,
    phone ?? null,
    email ?? null,
    address ?? null,
    gstin ?? null,
    notes ?? null,
    id
  );
  const supplier = await db.get('SELECT * FROM suppliers WHERE id = ?', id);
  return res.json({ supplier });
}));

// Bulk CSV / Supermarket Import
const bulkItemSchema = z.object({
  name: z.string().min(1),
  sku: z.string().optional().default(''),
  barcode: z.string().optional().default(''),
  category_name: z.string().optional().default(''),
  purchase_price_paise: z.number().int().min(0).default(0),
  selling_price_paise: z.number().int().min(0).default(0),
  current_stock: z.number().int().min(0).default(0),
  minimum_stock: z.number().int().min(0).default(5),
  unit: z.string().optional().default('pcs'),
});

router.post('/products/bulk-import', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length === 0) {
    return res.status(400).json({ error: 'No items provided for import' });
  }

  let created = 0;
  let updated = 0;
  const errors = [];

  try {
    await db.transaction(async (tx) => {
      for (let i = 0; i < items.length; i++) {
        const parsed = bulkItemSchema.safeParse(items[i]);
        if (!parsed.success) {
          errors.push(`Row ${i + 1}: ${parsed.error.issues[0]?.message || 'Invalid row'}`);
          continue;
        }
        const d = parsed.data;
        let categoryId = null;
        if (d.category_name.trim()) {
          const catName = d.category_name.trim();
          let cat = await tx.get('SELECT id FROM categories WHERE LOWER(name) = LOWER(?)', catName);
          if (!cat) {
            const info = await tx.run('INSERT INTO categories (name) VALUES (?)', catName);
            categoryId = info.lastInsertRowid;
          } else {
            categoryId = cat.id;
          }
        }

        const skuVal = d.sku.trim() || `SKU-${Date.now().toString().slice(-4)}-${i + 1}`;
        const barcodeVal = d.barcode.trim();

        let existing = await tx.get('SELECT * FROM products WHERE sku = ?', skuVal);
        if (!existing && barcodeVal) {
          existing = await tx.get("SELECT * FROM products WHERE barcode = ? AND barcode != ''", barcodeVal);
        }

        if (existing) {
          const newStock = existing.current_stock + d.current_stock;
          await tx.run(
            `UPDATE products SET
              name = ?,
              barcode = CASE WHEN ? != '' THEN ? ELSE barcode END,
              category_id = COALESCE(?, category_id),
              purchase_price_paise = ?,
              selling_price_paise = ?,
              current_stock = ?,
              minimum_stock = ?,
              unit = ?,
              is_active = 1,
              updated_at = datetime('now', 'localtime')
            WHERE id = ?`,
            d.name.trim(),
            barcodeVal,
            barcodeVal,
            categoryId,
            d.purchase_price_paise,
            d.selling_price_paise,
            newStock,
            d.minimum_stock,
            d.unit.trim() || 'pcs',
            existing.id
          );

          if (d.current_stock > 0) {
            await tx.run(
              `INSERT INTO stock_movements (product_id, movement_type, quantity, reference_type, reference_id, previous_stock, new_stock, note, created_by)
               VALUES (?, 'purchase', ?, 'bulk_import', ?, ?, ?, 'Bulk stock import', ?)`,
              existing.id,
              d.current_stock,
              existing.id,
              existing.current_stock,
              newStock,
              req.user.id
            );
          }
          updated += 1;
        } else {
          const info = await tx.run(
            `INSERT INTO products (name, sku, barcode, category_id, purchase_price_paise, selling_price_paise, current_stock, minimum_stock, unit, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            d.name.trim(),
            skuVal,
            barcodeVal,
            categoryId,
            d.purchase_price_paise,
            d.selling_price_paise,
            d.current_stock,
            d.minimum_stock,
            d.unit.trim() || 'pcs'
          );

          if (d.current_stock > 0) {
            await tx.run(
              `INSERT INTO stock_movements (product_id, movement_type, quantity, reference_type, reference_id, previous_stock, new_stock, note, created_by)
               VALUES (?, 'adjustment_add', ?, 'bulk_import', ?, 0, ?, 'Opening stock via bulk import', ?)`,
              info.lastInsertRowid,
              d.current_stock,
              info.lastInsertRowid,
              d.current_stock,
              req.user.id
            );
          }
          created += 1;
        }
      }
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  return res.status(201).json({ created, updated, errors });
}));

export default router;
