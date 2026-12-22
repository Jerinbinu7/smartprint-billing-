import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initDatabase } from './db.js';
import authRoutes from './routes/auth.js';
import productRoutes from './routes/products.js';
import inventoryRoutes from './routes/inventory.js';
import salesRoutes from './routes/sales.js';
import expenseRoutes from './routes/expenses.js';
import reportRoutes from './routes/reports.js';
import printOrderRoutes from './routes/printOrders.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/api/v1/health', async (_req, res) => {
  let dbStatus = 'ok';
  let dbError = null;
  let dbCode = null;
  try {
    await initDatabase();
  } catch (err) {
    dbStatus = 'error';
    dbError = err.message || String(err);
    dbCode = err.code || null;
  }
  const rawUrl = (process.env.TURSO_DATABASE_URL || '').trim().replace(/^['"]+|['"]+$/g, '');
  let tursoHost = null;
  if (rawUrl) {
    try {
      tursoHost = new URL(rawUrl.replace(/^libsql:\/\//, 'https://')).host;
    } catch {
      tursoHost = 'invalid-url-format';
    }
  }
  res.json({
    status: dbStatus === 'ok' ? 'ok' : 'error',
    service: 'SmartPrint API',
    version: '1.0.0',
    storage: process.env.TURSO_DATABASE_URL ? 'turso' : 'local-sqlite',
    tursoHost,
    hasAuthToken: Boolean(process.env.TURSO_AUTH_TOKEN),
    uploads: process.env.BLOB_READ_WRITE_TOKEN ? 'vercel-blob' : 'local-disk',
    dbCode,
    dbError,
  });
});

// Ensure database schema & defaults are initialized (cached promise)
app.use('/api', async (_req, _res, next) => {
  try {
    await initDatabase();
    next();
  } catch (err) {
    next(err);
  }
});

app.use('/api/v1', authRoutes);
app.use('/api/v1', productRoutes);
app.use('/api/v1', inventoryRoutes);
app.use('/api/v1', salesRoutes);
app.use('/api/v1', expenseRoutes);
app.use('/api/v1', reportRoutes);
app.use('/api/v1', printOrderRoutes);

const distDir = path.join(__dirname, '..', 'dist');
if (!process.env.VERCEL && fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res) => {
    if (!req.path.startsWith('/api')) {
      res.sendFile(path.join(distDir, 'index.html'));
    }
  });
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

if (!process.env.VERCEL) {
  initDatabase()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`SmartPrint API running on http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to initialize database:', err);
      process.exit(1);
    });
}

export default app;
