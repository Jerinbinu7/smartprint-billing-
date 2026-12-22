import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Services
router.get('/services', authenticate, wrap(async (req, res) => {
  const { active_only } = req.query;
  const where = active_only === '1' || active_only === 'true' ? 'WHERE is_active = 1' : '';
  const services = await db.all(`SELECT * FROM services ${where} ORDER BY id ASC`);
  return res.json({ services });
}));

const serviceSchema = z.object({
  name: z.string().min(1),
  category: z.string().min(1).default('Printing'),
  pricing_type: z.enum(['fixed', 'manual', 'per_page', 'per_copy', 'custom']).default('manual'),
  default_price_paise: z.number().int().min(0).default(0),
  material_consumption_json: z.string().optional().default('[]'),
  is_active: z.number().int().min(0).max(1).optional().default(1),
});

router.post('/services', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const parsed = serviceSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid service' });
  const d = parsed.data;
  const info = await db.run(
    `INSERT INTO services (name, category, pricing_type, default_price_paise, material_consumption_json, is_active)
     VALUES (?, ?, ?, ?, ?, ?)`,
    d.name.trim(),
    d.category.trim(),
    d.pricing_type,
    d.default_price_paise,
    d.material_consumption_json,
    d.is_active
  );
  const service = await db.get('SELECT * FROM services WHERE id = ?', info.lastInsertRowid);
  return res.status(201).json({ service });
}));

router.put('/services/:id', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await db.get('SELECT * FROM services WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Service not found' });

  const parsed = serviceSchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid service' });
  const d = parsed.data;

  await db.run(
    `UPDATE services SET
      name = COALESCE(?, name),
      category = COALESCE(?, category),
      pricing_type = COALESCE(?, pricing_type),
      default_price_paise = COALESCE(?, default_price_paise),
      material_consumption_json = COALESCE(?, material_consumption_json),
      is_active = COALESCE(?, is_active)
    WHERE id = ?`,
    d.name?.trim() ?? null,
    d.category?.trim() ?? null,
    d.pricing_type ?? null,
    d.default_price_paise ?? null,
    d.material_consumption_json ?? null,
    d.is_active ?? null,
    id
  );
  const service = await db.get('SELECT * FROM services WHERE id = ?', id);
  return res.json({ service });
}));

router.delete('/services/:id', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  await db.run('DELETE FROM services WHERE id = ?', id);
  return res.json({ success: true });
}));

async function generateInvoiceNumber(tx) {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `SP-${y}${m}${d}-`;
  const row = await tx.get(
    'SELECT invoice_number FROM sales WHERE invoice_number LIKE ? ORDER BY id DESC LIMIT 1',
    `${prefix}%`
  );
  let seq = 1;
  if (row && row.invoice_number) {
    const lastSeq = parseInt(row.invoice_number.slice(prefix.length), 10);
    if (!Number.isNaN(lastSeq)) seq = lastSeq + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

const createSaleSchema = z.object({
  customer_name: z.string().optional().default(''),
  customer_phone: z.string().optional().default(''),
  discount_paise: z.number().int().min(0).optional().default(0),
  payment_method: z.enum(['cash', 'upi', 'card', 'online', 'pending']),
  notes: z.string().optional().default(''),
  items: z.array(
    z.object({
      item_type: z.enum(['product', 'service']),
      product_id: z.number().int().positive().nullable().optional(),
      service_id: z.number().int().positive().nullable().optional(),
      item_name: z.string().min(1),
      quantity: z.number().int().positive(),
      unit_price_paise: z.number().int().min(0),
      discount_paise: z.number().int().min(0).optional().default(0),
    })
  ).min(1, 'At least one item is required'),
});

router.post('/sales', authenticate, wrap(async (req, res) => {
  const parsed = createSaleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bill data' });
  }
  const d = parsed.data;

  const hasProducts = d.items.some((i) => i.item_type === 'product');
  const hasServices = d.items.some((i) => i.item_type === 'service');
  const saleType = hasProducts && hasServices ? 'mixed' : hasServices ? 'quick_service' : 'pos';

  let subtotalPaise = 0;
  for (const item of d.items) {
    const lineTotal = Math.max(0, item.quantity * item.unit_price_paise - (item.discount_paise || 0));
    subtotalPaise += lineTotal;
  }
  const billDiscount = Math.min(subtotalPaise, d.discount_paise || 0);
  const totalPaise = Math.max(0, subtotalPaise - billDiscount);
  const paymentStatus = d.payment_method === 'pending' ? 'pending' : 'paid';

  try {
    const result = await db.transaction(async (tx) => {
      const invoiceNumber = await generateInvoiceNumber(tx);
      const saleInfo = await tx.run(
        `INSERT INTO sales (invoice_number, customer_name, customer_phone, sale_type, subtotal_paise, discount_paise, total_paise, payment_method, payment_status, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        invoiceNumber,
        d.customer_name.trim(),
        d.customer_phone.trim(),
        saleType,
        subtotalPaise,
        billDiscount,
        totalPaise,
        d.payment_method,
        paymentStatus,
        d.notes.trim(),
        req.user.id
      );

      const saleId = saleInfo.lastInsertRowid;

      for (const item of d.items) {
        const lineTotal = Math.max(0, item.quantity * item.unit_price_paise - (item.discount_paise || 0));
        let costPricePaise = 0;
        let product = null;
        if (item.item_type === 'product' && item.product_id) {
          product = await tx.get('SELECT * FROM products WHERE id = ?', item.product_id);
          if (!product) throw new Error(`Product ID ${item.product_id} not found`);
          costPricePaise = product.purchase_price_paise || 0;
        }

        await tx.run(
          `INSERT INTO sale_items (sale_id, item_type, product_id, service_id, item_name, quantity, unit_price_paise, cost_price_paise, discount_paise, total_paise)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          saleId,
          item.item_type,
          item.product_id ?? null,
          item.service_id ?? null,
          item.item_name.trim(),
          item.quantity,
          item.unit_price_paise,
          costPricePaise,
          item.discount_paise || 0,
          lineTotal
        );

        if (product) {
          const prev = product.current_stock;
          const next = Math.max(0, prev - item.quantity);
          await tx.run("UPDATE products SET current_stock = ?, updated_at = datetime('now', 'localtime') WHERE id = ?", next, product.id);
          await tx.run(
            `INSERT INTO stock_movements (product_id, movement_type, quantity, reference_type, reference_id, previous_stock, new_stock, note, created_by)
             VALUES (?, 'sale', ?, 'sale', ?, ?, ?, ?, ?)`,
            product.id,
            item.quantity,
            saleId,
            prev,
            next,
            `Sold on ${invoiceNumber}`,
            req.user.id
          );
        } else if (item.item_type === 'service' && item.service_id) {
          const svc = await tx.get('SELECT material_consumption_json FROM services WHERE id = ?', item.service_id);
          if (svc && svc.material_consumption_json) {
            let materials = [];
            try {
              materials = JSON.parse(svc.material_consumption_json);
            } catch {
              materials = [];
            }
            for (const mat of materials) {
              if (!mat.productId || !mat.qty) continue;
              const prod = await tx.get('SELECT * FROM products WHERE id = ?', mat.productId);
              if (!prod) continue;
              const deductQty = mat.qty * item.quantity;
              const prev = prod.current_stock;
              const next = Math.max(0, prev - deductQty);
              await tx.run("UPDATE products SET current_stock = ?, updated_at = datetime('now', 'localtime') WHERE id = ?", next, prod.id);
              await tx.run(
                `INSERT INTO stock_movements (product_id, movement_type, quantity, reference_type, reference_id, previous_stock, new_stock, note, created_by)
                 VALUES (?, 'service_consumption', ?, 'sale', ?, ?, ?, ?, ?)`,
                prod.id,
                deductQty,
                saleId,
                prev,
                next,
                `Service material for ${item.item_name} (${invoiceNumber})`,
                req.user.id
              );
            }
          }
        }
      }

      const sale = await tx.get('SELECT * FROM sales WHERE id = ?', saleId);
      const items = await tx.all('SELECT * FROM sale_items WHERE sale_id = ?', saleId);
      return { sale, items };
    });

    return res.status(201).json(result);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
}));

router.get('/sales', authenticate, wrap(async (req, res) => {
  const { search = '', payment_status, payment_method, sale_type, from, to, limit = 100 } = req.query;
  const conditions = [];
  const params = [];

  if (search) {
    conditions.push('(s.invoice_number LIKE ? OR s.customer_name LIKE ? OR s.customer_phone LIKE ?)');
    const q = `%${search.trim()}%`;
    params.push(q, q, q);
  }
  if (payment_status) {
    conditions.push('s.payment_status = ?');
    params.push(payment_status);
  }
  if (payment_method) {
    conditions.push('s.payment_method = ?');
    params.push(payment_method);
  }
  if (sale_type) {
    conditions.push('s.sale_type = ?');
    params.push(sale_type);
  }
  if (from) {
    conditions.push('date(s.created_at) >= date(?)');
    params.push(from);
  }
  if (to) {
    conditions.push('date(s.created_at) <= date(?)');
    params.push(to);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const sales = await db.all(
    `SELECT s.*, u.name AS cashier_name,
      (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS item_count
     FROM sales s
     LEFT JOIN users u ON s.created_by = u.id
     ${where}
     ORDER BY s.id DESC
     LIMIT ?`,
    ...params,
    Number(limit)
  );

  return res.json({ sales });
}));

router.get('/sales/:id', authenticate, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const sale = await db.get(
    `SELECT s.*, u.name AS cashier_name
     FROM sales s
     LEFT JOIN users u ON s.created_by = u.id
     WHERE s.id = ?`,
    id
  );
  if (!sale) return res.status(404).json({ error: 'Invoice not found' });

  const items = await db.all('SELECT * FROM sale_items WHERE sale_id = ?', id);
  return res.json({ sale, items });
}));

router.patch('/sales/:id/pay', authenticate, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const { payment_method = 'cash' } = req.body;
  const sale = await db.get('SELECT * FROM sales WHERE id = ?', id);
  if (!sale) return res.status(404).json({ error: 'Invoice not found' });
  if (sale.payment_status === 'refunded') return res.status(400).json({ error: 'Cannot pay a refunded bill' });

  await db.run("UPDATE sales SET payment_status = 'paid', payment_method = ? WHERE id = ?", payment_method, id);
  const updated = await db.get('SELECT * FROM sales WHERE id = ?', id);
  return res.json({ sale: updated });
}));

router.post('/sales/:id/refund', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  const sale = await db.get('SELECT * FROM sales WHERE id = ?', id);
  if (!sale) return res.status(404).json({ error: 'Invoice not found' });
  if (sale.payment_status === 'refunded') return res.status(400).json({ error: 'Invoice already refunded' });

  const items = await db.all('SELECT * FROM sale_items WHERE sale_id = ?', id);

  try {
    const updated = await db.transaction(async (tx) => {
      await tx.run("UPDATE sales SET payment_status = 'refunded' WHERE id = ?", id);
      for (const item of items) {
        if (item.item_type === 'product' && item.product_id) {
          const prod = await tx.get('SELECT * FROM products WHERE id = ?', item.product_id);
          if (prod) {
            const prev = prod.current_stock;
            const next = prev + item.quantity;
            await tx.run("UPDATE products SET current_stock = ?, updated_at = datetime('now', 'localtime') WHERE id = ?", next, prod.id);
            await tx.run(
              `INSERT INTO stock_movements (product_id, movement_type, quantity, reference_type, reference_id, previous_stock, new_stock, note, created_by)
               VALUES (?, 'refund_return', ?, 'sale_refund', ?, ?, ?, ?, ?)`,
              prod.id,
              item.quantity,
              id,
              prev,
              next,
              `Refund for ${sale.invoice_number}`,
              req.user.id
            );
          }
        }
      }
      return tx.get('SELECT * FROM sales WHERE id = ?', id);
    });

    return res.json({ sale: updated });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
}));

export default router;
