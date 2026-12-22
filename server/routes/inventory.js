import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.get('/inventory', authenticate, wrap(async (_req, res) => {
  const products = await db.all(`
    SELECT p.*, c.name AS category_name, s.name AS supplier_name,
      (p.current_stock * p.purchase_price_paise) AS stock_cost_value_paise,
      (p.current_stock * p.selling_price_paise) AS stock_retail_value_paise
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    WHERE p.is_active = 1
    ORDER BY (p.current_stock <= p.minimum_stock) DESC, p.name ASC
  `);

  const summary = products.reduce(
    (acc, p) => {
      acc.totalItems += 1;
      acc.totalUnits += p.current_stock;
      acc.totalCostValuePaise += p.stock_cost_value_paise;
      acc.totalRetailValuePaise += p.stock_retail_value_paise;
      if (p.current_stock <= p.minimum_stock) acc.lowStockCount += 1;
      return acc;
    },
    { totalItems: 0, totalUnits: 0, totalCostValuePaise: 0, totalRetailValuePaise: 0, lowStockCount: 0 }
  );

  return res.json({ products, summary });
}));

router.get('/inventory/low-stock', authenticate, wrap(async (_req, res) => {
  const products = await db.all(`
    SELECT p.*, c.name AS category_name, s.name AS supplier_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    WHERE p.is_active = 1 AND p.current_stock <= p.minimum_stock
    ORDER BY p.current_stock ASC
  `);
  return res.json({ products });
}));

router.get('/inventory/history', authenticate, wrap(async (req, res) => {
  const { product_id, limit = 100 } = req.query;
  const where = product_id ? 'WHERE sm.product_id = ?' : '';
  const params = product_id ? [Number(product_id), Number(limit)] : [Number(limit)];
  const movements = await db.all(
    `SELECT sm.*, p.name AS product_name, p.sku, u.name AS user_name
     FROM stock_movements sm
     JOIN products p ON sm.product_id = p.id
     LEFT JOIN users u ON sm.created_by = u.id
     ${where}
     ORDER BY sm.id DESC
     LIMIT ?`,
    ...params
  );
  return res.json({ movements });
}));

const adjustmentSchema = z.object({
  product_id: z.number().int().positive(),
  adjustment_type: z.enum(['adjustment_add', 'adjustment_reduce', 'damaged']),
  quantity: z.number().int().positive(),
  note: z.string().optional().default(''),
});

router.post('/inventory/adjustment', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const parsed = adjustmentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid adjustment data' });
  }
  const { product_id, adjustment_type, quantity, note } = parsed.data;
  const product = await db.get('SELECT * FROM products WHERE id = ?', product_id);
  if (!product) return res.status(404).json({ error: 'Product not found' });

  const prev = product.current_stock;
  const delta = adjustment_type === 'adjustment_add' ? quantity : -quantity;
  const next = Math.max(0, prev + delta);

  await db.transaction(async (tx) => {
    await tx.run("UPDATE products SET current_stock = ?, updated_at = datetime('now', 'localtime') WHERE id = ?", next, product_id);
    await tx.run(
      `INSERT INTO stock_movements (product_id, movement_type, quantity, reference_type, reference_id, previous_stock, new_stock, note, created_by)
       VALUES (?, ?, ?, 'manual_adjustment', NULL, ?, ?, ?, ?)`,
      product_id,
      adjustment_type,
      quantity,
      prev,
      next,
      note.trim(),
      req.user.id
    );
  });

  return res.json({ product_id, previous_stock: prev, new_stock: next });
}));

const purchaseSchema = z.object({
  supplier_id: z.number().int().positive().nullable().optional(),
  invoice_ref: z.string().optional().default(''),
  payment_method: z.string().default('cash'),
  notes: z.string().optional().default(''),
  record_expense: z.boolean().optional().default(true),
  items: z.array(
    z.object({
      product_id: z.number().int().positive(),
      quantity: z.number().int().positive(),
      unit_cost_paise: z.number().int().min(0),
    })
  ).min(1),
});

router.post('/inventory/purchase', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const parsed = purchaseSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid purchase data' });
  }
  const { supplier_id, invoice_ref, payment_method, notes, record_expense, items } = parsed.data;
  const totalPaise = items.reduce((sum, item) => sum + item.quantity * item.unit_cost_paise, 0);

  try {
    const purchaseId = await db.transaction(async (tx) => {
      const purchaseInfo = await tx.run(
        `INSERT INTO purchases (supplier_id, invoice_ref, total_paise, payment_method, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        supplier_id ?? null,
        invoice_ref.trim(),
        totalPaise,
        payment_method,
        notes.trim(),
        req.user.id
      );

      const pId = purchaseInfo.lastInsertRowid;

      for (const item of items) {
        const product = await tx.get('SELECT * FROM products WHERE id = ?', item.product_id);
        if (!product) {
          throw new Error(`Product ${item.product_id} not found`);
        }
        const lineTotal = item.quantity * item.unit_cost_paise;
        await tx.run(
          `INSERT INTO purchase_items (purchase_id, product_id, quantity, unit_cost_paise, total_paise)
           VALUES (?, ?, ?, ?, ?)`,
          pId,
          item.product_id,
          item.quantity,
          item.unit_cost_paise,
          lineTotal
        );

        const prevStock = product.current_stock;
        const newStock = prevStock + item.quantity;
        await tx.run(
          "UPDATE products SET current_stock = ?, purchase_price_paise = ?, updated_at = datetime('now', 'localtime') WHERE id = ?",
          newStock,
          item.unit_cost_paise,
          item.product_id
        );

        await tx.run(
          `INSERT INTO stock_movements (product_id, movement_type, quantity, reference_type, reference_id, previous_stock, new_stock, note, created_by)
           VALUES (?, 'purchase', ?, 'purchase', ?, ?, ?, ?, ?)`,
          item.product_id,
          item.quantity,
          pId,
          prevStock,
          newStock,
          invoice_ref ? `Purchase #${invoice_ref}` : `Purchase #${pId}`,
          req.user.id
        );
      }

      if (record_expense && totalPaise > 0) {
        await tx.run(
          `INSERT INTO expenses (category, title, amount_paise, payment_method, notes, created_by)
           VALUES ('purchase', ?, ?, ?, ?, ?)`,
          invoice_ref ? `Stock Purchase (${invoice_ref})` : `Stock Purchase #${pId}`,
          totalPaise,
          payment_method,
          notes.trim(),
          req.user.id
        );
      }

      return pId;
    });

    return res.status(201).json({ purchase_id: purchaseId, total_paise: totalPaise });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
}));

export default router;
