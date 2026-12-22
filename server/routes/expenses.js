import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();

router.get('/expenses', authenticate, (req, res) => {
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
  const expenses = db.prepare(`
    SELECT e.*, u.name AS user_name
    FROM expenses e
    LEFT JOIN users u ON e.created_by = u.id
    ${where}
    ORDER BY e.expense_date DESC, e.id DESC
    LIMIT ?
  `).all(...params, Number(limit));

  return res.json({ expenses });
});

const expenseSchema = z.object({
  category: z.enum(['purchase', 'operating', 'electricity', 'staff', 'supplier_payment', 'other']),
  title: z.string().min(1),
  amount_paise: z.number().int().positive(),
  payment_method: z.string().default('cash'),
  expense_date: z.string().optional(),
  notes: z.string().optional().default(''),
});

router.post('/expenses', authenticate, requireRole('owner', 'manager'), (req, res) => {
  const parsed = expenseSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid expense' });
  const d = parsed.data;
  const dateVal = d.expense_date || new Date().toISOString().slice(0, 10);

  const info = db.prepare(`
    INSERT INTO expenses (category, title, amount_paise, payment_method, expense_date, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(d.category, d.title.trim(), d.amount_paise, d.payment_method, dateVal, d.notes.trim(), req.user.id);

  const expense = db.prepare('SELECT * FROM expenses WHERE id = ?').get(info.lastInsertRowid);
  return res.status(201).json({ expense });
});

router.delete('/expenses/:id', authenticate, requireRole('owner'), (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
  return res.json({ success: true });
});

// Shop settings
router.get('/settings', authenticate, (req, res) => {
  const rows = db.prepare('SELECT key, value FROM shop_settings').all();
  const settings = {};
  for (const r of rows) settings[r.key] = r.value;
  return res.json({ settings });
});

router.put('/settings', authenticate, requireRole('owner'), (req, res) => {
  const entries = Object.entries(req.body || {});
  const upsert = db.prepare('INSERT INTO shop_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of entries) {
    upsert.run(String(k), String(v ?? ''));
  }
  const rows = db.prepare('SELECT key, value FROM shop_settings').all();
  const settings = {};
  for (const r of rows) settings[r.key] = r.value;
  return res.json({ settings });
});

export default router;
