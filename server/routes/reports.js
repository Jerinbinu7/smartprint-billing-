import { Router } from 'express';
import { db } from '../db.js';
import { authenticate } from '../middleware/auth.js';

const router = Router();

function resolveDateRange(range, from, to) {
  const today = new Date();
  const fmt = (d) => d.toISOString().slice(0, 10);
  const todayStr = fmt(today);

  if (range === 'yesterday') {
    const y = new Date(today);
    y.setDate(y.getDate() - 1);
    const s = fmt(y);
    return { fromDate: s, toDate: s };
  }
  if (range === '7d') {
    const d = new Date(today);
    d.setDate(d.getDate() - 6);
    return { fromDate: fmt(d), toDate: todayStr };
  }
  if (range === '30d') {
    const d = new Date(today);
    d.setDate(d.getDate() - 29);
    return { fromDate: fmt(d), toDate: todayStr };
  }
  if (range === 'month') {
    const d = new Date(today.getFullYear(), today.getMonth(), 1);
    return { fromDate: fmt(d), toDate: todayStr };
  }
  if (range === 'custom' && from && to) {
    return { fromDate: from, toDate: to };
  }
  return { fromDate: todayStr, toDate: todayStr };
}

router.get('/dashboard/overview', authenticate, (req, res) => {
  const { range = 'today', from, to } = req.query;
  const { fromDate, toDate } = resolveDateRange(range, from, to);

  const todaySales = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_paise ELSE 0 END), 0) AS revenue_paise,
      COUNT(*) AS bill_count
    FROM sales
    WHERE date(created_at) = date('now', 'localtime') AND payment_status != 'refunded'
  `).get();

  const monthSales = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_paise ELSE 0 END), 0) AS revenue_paise,
      COUNT(*) AS bill_count
    FROM sales
    WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime') AND payment_status != 'refunded'
  `).get();

  const rangeSales = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_paise ELSE 0 END), 0) AS revenue_paise,
      COUNT(*) AS bill_count,
      COALESCE(SUM(CASE WHEN payment_status = 'pending' THEN total_paise ELSE 0 END), 0) AS pending_paise
    FROM sales
    WHERE date(created_at) BETWEEN date(?) AND date(?) AND payment_status != 'refunded'
  `).get(fromDate, toDate);

  const rangeExpenses = db.prepare(`
    SELECT COALESCE(SUM(amount_paise), 0) AS total_paise
    FROM expenses
    WHERE date(expense_date) BETWEEN date(?) AND date(?)
  `).get(fromDate, toDate);

  const lowStockCount = db.prepare(`
    SELECT COUNT(*) AS cnt FROM products WHERE is_active = 1 AND current_stock <= minimum_stock
  `).get().cnt;

  const pendingPayments = db.prepare(`
    SELECT COUNT(*) AS cnt, COALESCE(SUM(total_paise), 0) AS total_paise
    FROM sales WHERE payment_status = 'pending'
  `).get();

  const recentSales = db.prepare(`
    SELECT s.*, u.name AS cashier_name
    FROM sales s
    LEFT JOIN users u ON s.created_by = u.id
    ORDER BY s.id DESC
    LIMIT 8
  `).all();

  const paymentBreakdown = db.prepare(`
    SELECT payment_method, COUNT(*) AS count, COALESCE(SUM(total_paise), 0) AS total_paise
    FROM sales
    WHERE date(created_at) BETWEEN date(?) AND date(?) AND payment_status = 'paid'
    GROUP BY payment_method
  `).all(fromDate, toDate);

  return res.json({
    range: { fromDate, toDate },
    today: todaySales,
    month: monthSales,
    selectedRange: {
      revenue_paise: rangeSales.revenue_paise,
      bill_count: rangeSales.bill_count,
      expenses_paise: rangeExpenses.total_paise,
      estimated_profit_paise: rangeSales.revenue_paise - rangeExpenses.total_paise,
    },
    lowStockCount,
    pendingPayments,
    recentSales,
    paymentBreakdown,
  });
});

router.get('/reports/sales', authenticate, (req, res) => {
  const { from, to } = req.query;
  const { fromDate, toDate } = resolveDateRange(from && to ? 'custom' : '30d', from, to);

  const daily = db.prepare(`
    SELECT date(created_at) AS date,
      COUNT(*) AS bills,
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_paise ELSE 0 END), 0) AS revenue_paise
    FROM sales
    WHERE date(created_at) BETWEEN date(?) AND date(?) AND payment_status != 'refunded'
    GROUP BY date(created_at)
    ORDER BY date(created_at) DESC
  `).all(fromDate, toDate);

  const byProduct = db.prepare(`
    SELECT si.item_name, SUM(si.quantity) AS total_qty, SUM(si.total_paise) AS revenue_paise
    FROM sale_items si
    JOIN sales s ON si.sale_id = s.id
    WHERE si.item_type = 'product' AND s.payment_status = 'paid'
      AND date(s.created_at) BETWEEN date(?) AND date(?)
    GROUP BY si.item_name
    ORDER BY revenue_paise DESC
    LIMIT 20
  `).all(fromDate, toDate);

  const byService = db.prepare(`
    SELECT si.item_name, SUM(si.quantity) AS total_qty, SUM(si.total_paise) AS revenue_paise
    FROM sale_items si
    JOIN sales s ON si.sale_id = s.id
    WHERE si.item_type = 'service' AND s.payment_status = 'paid'
      AND date(s.created_at) BETWEEN date(?) AND date(?)
    GROUP BY si.item_name
    ORDER BY revenue_paise DESC
  `).all(fromDate, toDate);

  const byPaymentMethod = db.prepare(`
    SELECT payment_method, COUNT(*) AS count, SUM(total_paise) AS total_paise
    FROM sales
    WHERE payment_status = 'paid' AND date(created_at) BETWEEN date(?) AND date(?)
    GROUP BY payment_method
  `).all(fromDate, toDate);

  const expensesByCategory = db.prepare(`
    SELECT category, COUNT(*) AS count, SUM(amount_paise) AS total_paise
    FROM expenses
    WHERE date(expense_date) BETWEEN date(?) AND date(?)
    GROUP BY category
  `).all(fromDate, toDate);

  return res.json({
    range: { fromDate, toDate },
    daily,
    byProduct,
    byService,
    byPaymentMethod,
    expensesByCategory,
  });
});

export default router;
