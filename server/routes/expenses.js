import { Router } from 'express';
import { z } from 'zod';
import { db, resetShopTransactionData } from '../db.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.get('/expenses', authenticate, wrap(async (req, res) => {
  const { category, from, to, limit = 100 } = req.query;
  const conditions = [];
  const params = [];

  if (category) {
    conditions.push('e.category = ?');
    params.push(category);
  }
  if (from) {
    conditions.push('date(e.expense_date) >= date(?)');
    params.push(from);
  }
  if (to) {
    conditions.push('date(e.expense_date) <= date(?)');
    params.push(to);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const expenses = await db.all(
    `SELECT e.*, u.name AS user_name
     FROM expenses e
     LEFT JOIN users u ON e.created_by = u.id
     ${where}
     ORDER BY e.expense_date DESC, e.id DESC
     LIMIT ?`,
    ...params,
    Number(limit)
  );

  return res.json({ expenses });
}));

const expenseSchema = z.object({
  category: z.enum(['purchase', 'operating', 'electricity', 'staff', 'supplier_payment', 'other']),
  title: z.string().min(1),
  amount_paise: z.number().int().positive(),
  payment_method: z.string().default('cash'),
  expense_date: z.string().optional(),
  notes: z.string().optional().default(''),
});

router.post('/expenses', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const parsed = expenseSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid expense' });
  const d = parsed.data;
  const dateVal = d.expense_date || new Date().toISOString().slice(0, 10);

  const info = await db.run(
    `INSERT INTO expenses (category, title, amount_paise, payment_method, expense_date, notes, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    d.category,
    d.title.trim(),
    d.amount_paise,
    d.payment_method,
    dateVal,
    d.notes.trim(),
    req.user.id
  );

  const expense = await db.get('SELECT * FROM expenses WHERE id = ?', info.lastInsertRowid);
  return res.status(201).json({ expense });
}));

router.delete('/expenses/:id', authenticate, requireRole('owner'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  await db.run('DELETE FROM expenses WHERE id = ?', id);
  return res.json({ success: true });
}));

// Shop settings
router.get('/settings', authenticate, wrap(async (_req, res) => {
  const rows = await db.all('SELECT key, value FROM shop_settings');
  const settings = {};
  for (const r of rows) settings[r.key] = r.value;
  return res.json({ settings });
}));

router.put('/settings', authenticate, requireRole('owner'), wrap(async (req, res) => {
  const entries = Object.entries(req.body || {});
  for (const [k, v] of entries) {
    await db.run(
      'INSERT INTO shop_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      String(k),
      String(v ?? '')
    );
  }
  const rows = await db.all('SELECT key, value FROM shop_settings');
  const settings = {};
  for (const r of rows) settings[r.key] = r.value;
  return res.json({ settings });
}));

router.post('/settings/reset-data', authenticate, requireRole('owner'), wrap(async (_req, res) => {
  await resetShopTransactionData();
  return res.json({ success: true, message: 'All products, sales, purchases, expenses, and stock logs have been reset.' });
}));

export default router;
