import { Router } from 'express';
import { db } from '../db.js';
import { authenticate } from '../middleware/auth.js';

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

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

router.get('/dashboard/overview', authenticate, wrap(async (req, res) => {
  const { range = 'today', from, to } = req.query;
  const { fromDate, toDate } = resolveDateRange(range, from, to);

  const todaySales = await db.get(`
    SELECT
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_paise ELSE 0 END), 0) AS revenue_paise,
      COUNT(*) AS bill_count
    FROM sales
    WHERE date(created_at) = date('now', 'localtime') AND payment_status != 'refunded'
  `);

  const todayCogs = (await db.get(`
    SELECT COALESCE(SUM(si.quantity * si.cost_price_paise), 0) AS cogs_paise
    FROM sale_items si
    JOIN sales s ON si.sale_id = s.id
    WHERE date(s.created_at) = date('now', 'localtime') AND s.payment_status = 'paid'
  `))?.cogs_paise || 0;

  const todayOpEx = (await db.get(`
    SELECT COALESCE(SUM(amount_paise), 0) AS total_paise
    FROM expenses
    WHERE date(expense_date) = date('now', 'localtime') AND category != 'purchase'
  `))?.total_paise || 0;

  const monthSales = await db.get(`
    SELECT
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_paise ELSE 0 END), 0) AS revenue_paise,
      COUNT(*) AS bill_count
    FROM sales
    WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime') AND payment_status != 'refunded'
  `);

  const rangeSales = await db.get(
    `SELECT
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_paise ELSE 0 END), 0) AS revenue_paise,
      COUNT(*) AS bill_count,
      COALESCE(SUM(CASE WHEN payment_status = 'pending' THEN total_paise ELSE 0 END), 0) AS pending_paise
    FROM sales
    WHERE date(created_at) BETWEEN date(?) AND date(?) AND payment_status != 'refunded'`,
    fromDate,
    toDate
  );

  const rangeCogs = (await db.get(
    `SELECT COALESCE(SUM(si.quantity * si.cost_price_paise), 0) AS cogs_paise
    FROM sale_items si
    JOIN sales s ON si.sale_id = s.id
    WHERE date(s.created_at) BETWEEN date(?) AND date(?) AND s.payment_status = 'paid'`,
    fromDate,
    toDate
  ))?.cogs_paise || 0;

  const rangeOpEx = (await db.get(
    `SELECT COALESCE(SUM(amount_paise), 0) AS total_paise
    FROM expenses
    WHERE date(expense_date) BETWEEN date(?) AND date(?) AND category != 'purchase'`,
    fromDate,
    toDate
  ))?.total_paise || 0;

  const rangeAllExpenses = (await db.get(
    `SELECT COALESCE(SUM(amount_paise), 0) AS total_paise
    FROM expenses
    WHERE date(expense_date) BETWEEN date(?) AND date(?)`,
    fromDate,
    toDate
  ))?.total_paise || 0;

  const lowStockCount = (await db.get(
    'SELECT COUNT(*) AS cnt FROM products WHERE is_active = 1 AND current_stock <= minimum_stock'
  ))?.cnt || 0;

  const pendingPayments = await db.get(
    "SELECT COUNT(*) AS cnt, COALESCE(SUM(total_paise), 0) AS total_paise FROM sales WHERE payment_status = 'pending'"
  );

  const recentSales = await db.all(`
    SELECT s.*, u.name AS cashier_name
    FROM sales s
    LEFT JOIN users u ON s.created_by = u.id
    ORDER BY s.id DESC
    LIMIT 8
  `);

  const paymentBreakdown = await db.all(
    `SELECT payment_method, COUNT(*) AS count, COALESCE(SUM(total_paise), 0) AS total_paise
    FROM sales
    WHERE date(created_at) BETWEEN date(?) AND date(?) AND payment_status = 'paid'
    GROUP BY payment_method`,
    fromDate,
    toDate
  );

  const todayGrossProfit = todaySales.revenue_paise - todayCogs;
  const todayNetProfit = todayGrossProfit - todayOpEx;
  const rangeGrossProfit = rangeSales.revenue_paise - rangeCogs;
  const rangeNetProfit = rangeGrossProfit - rangeOpEx;

  return res.json({
    range: { fromDate, toDate },
    today: {
      ...todaySales,
      cogs_paise: todayCogs,
      gross_profit_paise: todayGrossProfit,
      operating_expenses_paise: todayOpEx,
      net_profit_paise: todayNetProfit,
    },
    month: monthSales,
    selectedRange: {
      revenue_paise: rangeSales.revenue_paise,
      bill_count: rangeSales.bill_count,
      cogs_paise: rangeCogs,
      gross_profit_paise: rangeGrossProfit,
      operating_expenses_paise: rangeOpEx,
      expenses_paise: rangeAllExpenses,
      net_profit_paise: rangeNetProfit,
      estimated_profit_paise: rangeNetProfit,
    },
    lowStockCount,
    pendingPayments,
    recentSales,
    paymentBreakdown,
  });
}));

router.get('/reports/sales', authenticate, wrap(async (req, res) => {
  const { from, to } = req.query;
  const { fromDate, toDate } = resolveDateRange(from || to ? 'custom' : '30d', from || '2000-01-01', to || new Date().toISOString().slice(0, 10));

  const dailySales = await db.all(
    `SELECT date(s.created_at) AS date,
      COUNT(DISTINCT s.id) AS bills,
      COALESCE(SUM(CASE WHEN s.payment_status = 'paid' THEN s.total_paise ELSE 0 END), 0) AS revenue_paise
    FROM sales s
    WHERE date(s.created_at) BETWEEN date(?) AND date(?) AND s.payment_status != 'refunded'
    GROUP BY date(s.created_at)
    ORDER BY date(s.created_at) DESC`,
    fromDate,
    toDate
  );

  const dailyCogsRows = await db.all(
    `SELECT date(s.created_at) AS date,
      COALESCE(SUM(si.quantity * si.cost_price_paise), 0) AS cogs_paise
    FROM sale_items si
    JOIN sales s ON si.sale_id = s.id
    WHERE date(s.created_at) BETWEEN date(?) AND date(?) AND s.payment_status = 'paid'
    GROUP BY date(s.created_at)`,
    fromDate,
    toDate
  );

  const dailyOpExRows = await db.all(
    `SELECT date(expense_date) AS date,
      COALESCE(SUM(amount_paise), 0) AS opex_paise
    FROM expenses
    WHERE date(expense_date) BETWEEN date(?) AND date(?) AND category != 'purchase'
    GROUP BY date(expense_date)`,
    fromDate,
    toDate
  );

  const cogsMap = Object.fromEntries(dailyCogsRows.map((r) => [r.date, r.cogs_paise]));
  const opexMap = Object.fromEntries(dailyOpExRows.map((r) => [r.date, r.opex_paise]));

  const daily = dailySales.map((d) => {
    const cogs = cogsMap[d.date] || 0;
    const opex = opexMap[d.date] || 0;
    const gross = d.revenue_paise - cogs;
    const net = gross - opex;
    return {
      ...d,
      cogs_paise: cogs,
      gross_profit_paise: gross,
      operating_expenses_paise: opex,
      net_profit_paise: net,
    };
  });

  const summary = daily.reduce(
    (acc, d) => {
      acc.bills += d.bills;
      acc.revenue_paise += d.revenue_paise;
      acc.cogs_paise += d.cogs_paise;
      acc.gross_profit_paise += d.gross_profit_paise;
      acc.operating_expenses_paise += d.operating_expenses_paise;
      acc.net_profit_paise += d.net_profit_paise;
      return acc;
    },
    { bills: 0, revenue_paise: 0, cogs_paise: 0, gross_profit_paise: 0, operating_expenses_paise: 0, net_profit_paise: 0 }
  );

  const byProduct = await db.all(
    `SELECT si.item_name,
      SUM(si.quantity) AS total_qty,
      SUM(si.total_paise) AS revenue_paise,
      SUM(si.quantity * si.cost_price_paise) AS cogs_paise,
      SUM(si.total_paise - (si.quantity * si.cost_price_paise)) AS profit_paise
    FROM sale_items si
    JOIN sales s ON si.sale_id = s.id
    WHERE si.item_type = 'product' AND s.payment_status = 'paid'
      AND date(s.created_at) BETWEEN date(?) AND date(?)
    GROUP BY si.item_name
    ORDER BY revenue_paise DESC
    LIMIT 50`,
    fromDate,
    toDate
  );

  const byService = await db.all(
    `SELECT si.item_name, SUM(si.quantity) AS total_qty, SUM(si.total_paise) AS revenue_paise
    FROM sale_items si
    JOIN sales s ON si.sale_id = s.id
    WHERE si.item_type = 'service' AND s.payment_status = 'paid'
      AND date(s.created_at) BETWEEN date(?) AND date(?)
    GROUP BY si.item_name
    ORDER BY revenue_paise DESC`,
    fromDate,
    toDate
  );

  const byPaymentMethod = await db.all(
    `SELECT payment_method, COUNT(*) AS count, SUM(total_paise) AS total_paise
    FROM sales
    WHERE payment_status = 'paid' AND date(created_at) BETWEEN date(?) AND date(?)
    GROUP BY payment_method`,
    fromDate,
    toDate
  );

  const expensesByCategory = await db.all(
    `SELECT category, COUNT(*) AS count, SUM(amount_paise) AS total_paise
    FROM expenses
    WHERE date(expense_date) BETWEEN date(?) AND date(?)
    GROUP BY category`,
    fromDate,
    toDate
  );

  return res.json({
    range: { fromDate, toDate },
    summary,
    daily,
    byProduct,
    byService,
    byPaymentMethod,
    expensesByCategory,
  });
}));

export default router;
