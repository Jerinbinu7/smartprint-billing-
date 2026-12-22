import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../db.js';
import { authenticate, requireRole, signToken } from '../middleware/auth.js';

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post('/auth/login', wrap(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Valid email and password are required' });
  }

  const user = await db.get('SELECT * FROM users WHERE email = ?', parsed.data.email.trim().toLowerCase());
  if (!user || !user.is_active) {
    return res.status(401).json({ error: 'Invalid credentials or inactive account' });
  }

  const valid = bcrypt.compareSync(parsed.data.password, user.password_hash);
  if (!valid) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const token = signToken(user);
  return res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
    },
  });
}));

router.get('/auth/me', authenticate, wrap(async (req, res) => {
  const user = await db.get('SELECT id, name, email, phone, role, is_active, created_at FROM users WHERE id = ?', req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  return res.json({ user });
}));

router.get('/users', authenticate, requireRole('owner', 'manager'), wrap(async (req, res) => {
  const users = await db.all('SELECT id, name, email, phone, role, is_active, created_at FROM users ORDER BY id ASC');
  return res.json({ users });
}));

const createUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  phone: z.string().optional().default(''),
  password: z.string().min(6),
  role: z.enum(['owner', 'manager', 'cashier', 'printing_staff']),
});

router.post('/users', authenticate, requireRole('owner'), wrap(async (req, res) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user data' });
  }
  const { name, email, phone, password, role } = parsed.data;
  const existing = await db.get('SELECT id FROM users WHERE email = ?', email.trim().toLowerCase());
  if (existing) return res.status(409).json({ error: 'Email already registered' });

  const hash = bcrypt.hashSync(password, 10);
  const info = await db.run(
    'INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)',
    name.trim(),
    email.trim().toLowerCase(),
    phone.trim(),
    hash,
    role
  );

  const created = await db.get('SELECT id, name, email, phone, role, is_active, created_at FROM users WHERE id = ?', info.lastInsertRowid);
  return res.status(201).json({ user: created });
}));

router.patch('/users/:id', authenticate, requireRole('owner'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  const { is_active, role, name, phone } = req.body;
  const existing = await db.get('SELECT * FROM users WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'User not found' });

  await db.run(
    `UPDATE users SET
      name = COALESCE(?, name),
      phone = COALESCE(?, phone),
      role = COALESCE(?, role),
      is_active = COALESCE(?, is_active)
    WHERE id = ?`,
    name ?? null,
    phone ?? null,
    role ?? null,
    typeof is_active === 'number' ? is_active : null,
    id
  );

  const updated = await db.get('SELECT id, name, email, phone, role, is_active, created_at FROM users WHERE id = ?', id);
  return res.json({ user: updated });
}));

export default router;
