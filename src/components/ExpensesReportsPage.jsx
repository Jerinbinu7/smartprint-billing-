import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Download, Printer } from 'lucide-react';
import { apiFetch, formatINR, rupeesToPaise } from '../lib/api.js';

const EXPENSE_CATEGORIES = [
  { id: 'operating', label: 'Operating' },
  { id: 'electricity', label: 'Electricity' },
  { id: 'staff', label: 'Staff' },
  { id: 'purchase', label: 'Purchase' },
  { id: 'supplier_payment', label: 'Supplier Payment' },
  { id: 'other', label: 'Other' },
];

export default function ExpensesReportsPage({ user, initialTab = 'expenses' }) {
  const [tab, setTab] = useState(initialTab);
  const [expenses, setExpenses] = useState([]);
  const [report, setReport] = useState(null);

  const todayStr = new Date().toISOString().slice(0, 10);
  const monthStartStr = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    .toISOString()
    .slice(0, 10);
  const [fromDate, setFromDate] = useState(monthStartStr);
  const [toDate, setToDate] = useState(todayStr);

  // Expense form
  const [category, setCategory] = useState('operating');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [expenseDate, setExpenseDate] = useState(todayStr);

  const canManage = user.role === 'owner' || user.role === 'manager';

  async function loadExpenses() {
    const res = await apiFetch('/expenses?limit=100');
    setExpenses(res.expenses || []);
  }

  async function loadReport() {
    const params = new URLSearchParams();
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);
    const res = await apiFetch(`/reports/sales?${params.toString()}`);
    setReport(res);
  }

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    loadExpenses();
    loadReport();
  }, [fromDate, toDate]);

  async function handleAddExpense(e) {
    e.preventDefault();
    await apiFetch('/expenses', {
      method: 'POST',
      body: JSON.stringify({
        category,
        title: title.trim(),
        amount_paise: rupeesToPaise(amount),
        payment_method: paymentMethod,
        expense_date: expenseDate,
      }),
    });
    setTitle('');
    setAmount('');
    loadExpenses();
    loadReport();
  }

  async function handleDeleteExpense(id) {
    if (!confirm('Delete this expense entry?')) return;
    await apiFetch(`/expenses/${id}`, { method: 'DELETE' });
    loadExpenses();
    loadReport();
  }

  function exportCsv() {
    if (!report) return;
    const fmt = (paise) => ((Number(paise) || 0) / 100).toFixed(2);
    const rows = [
      ['SmartPrint Sales & Profit Report', `${report.range.fromDate} to ${report.range.toDate}`],
      [],
      ['SUMMARY'],
      ['Total Bills', report.summary.bills],
      ['Total Sales (INR)', fmt(report.summary.revenue_paise)],
      ['Product Cost / COGS (INR)', fmt(report.summary.cogs_paise)],
      ['Gross Profit (INR)', fmt(report.summary.gross_profit_paise)],
      ['Operating Expenses (INR)', fmt(report.summary.operating_expenses_paise)],
      ['Net Profit (INR)', fmt(report.summary.net_profit_paise)],
      [],
      ['DAILY BREAKDOWN'],
      ['Date', 'Bills', 'Sales (INR)', 'COGS (INR)', 'Gross Profit (INR)', 'Operating Expenses (INR)', 'Net Profit (INR)'],
      ...report.daily.map((d) => [
        d.date,
        d.bills,
        fmt(d.revenue_paise),
        fmt(d.cogs_paise),
        fmt(d.gross_profit_paise),
        fmt(d.operating_expenses_paise),
        fmt(d.net_profit_paise),
      ]),
      [],
      ['PRODUCT SALES & PROFIT'],
      ['Product', 'Qty Sold', 'Revenue (INR)', 'COGS (INR)', 'Profit (INR)'],
      ...report.byProduct.map((p) => [
        `"${p.item_name.replace(/"/g, '""')}"`,
        p.total_qty,
        fmt(p.revenue_paise),
        fmt(p.cogs_paise),
        fmt(p.profit_paise),
      ]),
      [],
      ['PRINTING & SERVICES REVENUE'],
      ['Service', 'Qty', 'Revenue (INR)'],
      ...report.byService.map((s) => [
        `"${s.item_name.replace(/"/g, '""')}"`,
        s.total_qty,
        fmt(s.revenue_paise),
      ]),
    ];

    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartprint-report-${report.range.fromDate}-till-${report.range.toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Expenses, Profit & Reports</h1>
          <p className="text-sm text-slate-500">
            Track daily sales, COGS, net profit, and export reports till any date
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setTab('expenses')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
              tab === 'expenses' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            Expenses
          </button>
          <button
            onClick={() => setTab('reports')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
              tab === 'reports' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            Profit & Sales Reports
          </button>
        </div>
      </div>

      {tab === 'expenses' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {canManage && (
            <form
              onSubmit={handleAddExpense}
              className="lg:col-span-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4"
            >
              <h2 className="font-bold text-slate-900 text-sm">Record New Expense</h2>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Title / Description *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Monthly Electricity Bill"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Amount (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                  <option value="online">Bank / Online</option>
                </select>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Save Expense
              </button>
            </form>
          )}

          <div className={`${canManage ? 'lg:col-span-8' : 'lg:col-span-12'} bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto`}>
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Category</th>
                  <th className="px-4 py-3 font-semibold">Title</th>
                  <th className="px-4 py-3 font-semibold">Method</th>
                  <th className="px-4 py-3 font-semibold text-right">Amount</th>
                  {user.role === 'owner' && <th className="px-4 py-3" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                      No expenses recorded yet.
                    </td>
                  </tr>
                ) : (
                  expenses.map((ex) => (
                    <tr key={ex.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-xs text-slate-500">{ex.expense_date}</td>
                      <td className="px-4 py-3">
                        <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                          {ex.category.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">{ex.title}</td>
                      <td className="px-4 py-3 text-xs uppercase text-slate-500">{ex.payment_method}</td>
                      <td className="px-4 py-3 text-right font-bold text-rose-700">
                        {formatINR(ex.amount_paise)}
                      </td>
                      {user.role === 'owner' && (
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() => handleDeleteExpense(ex.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Date Range Filter & Export */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-medium text-slate-600">
                From Date:
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="ml-2 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Till Date:
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="ml-2 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setFromDate(todayStr);
                  setToDate(todayStr);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Today Only
              </button>
            </div>
            <div className="flex gap-2">
              <button
                onClick={exportCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV (Till {toDate || todayStr})
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print / PDF
              </button>
            </div>
          </div>

          {report && (
            <>
              {/* Summary KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="bg-white p-4 rounded-2xl border border-slate-200">
                  <p className="text-xs text-slate-500">Total Sales ({report.summary.bills} bills)</p>
                  <p className="text-lg font-bold text-slate-900 mt-1">{formatINR(report.summary.revenue_paise)}</p>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-slate-200">
                  <p className="text-xs text-slate-500">Product Cost (COGS)</p>
                  <p className="text-lg font-bold text-slate-700 mt-1">{formatINR(report.summary.cogs_paise)}</p>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-slate-200">
                  <p className="text-xs text-slate-500">Gross Profit</p>
                  <p className="text-lg font-bold text-sky-700 mt-1">{formatINR(report.summary.gross_profit_paise)}</p>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-slate-200">
                  <p className="text-xs text-slate-500">Operating Expenses</p>
                  <p className="text-lg font-bold text-rose-700 mt-1">{formatINR(report.summary.operating_expenses_paise)}</p>
                </div>
                <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-200">
                  <p className="text-xs text-emerald-800 font-medium">Net Profit</p>
                  <p className="text-lg font-bold text-emerald-900 mt-1">{formatINR(report.summary.net_profit_paise)}</p>
                </div>
              </div>

              {/* Daily Sales & Profit Table */}
              <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
                <div className="px-5 py-3.5 border-b border-slate-100">
                  <h3 className="font-bold text-slate-900 text-sm">Daily Sales & Profit Breakdown</h3>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Date</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Bills</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Sales</th>
                      <th className="px-4 py-2.5 font-semibold text-right">COGS</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Gross Profit</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Op. Expenses</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Net Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.daily.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                          No sales in this date range.
                        </td>
                      </tr>
                    ) : (
                      report.daily.map((d) => (
                        <tr key={d.date} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-medium text-slate-900">{d.date}</td>
                          <td className="px-4 py-2.5 text-right">{d.bills}</td>
                          <td className="px-4 py-2.5 text-right font-semibold">{formatINR(d.revenue_paise)}</td>
                          <td className="px-4 py-2.5 text-right text-slate-600">{formatINR(d.cogs_paise)}</td>
                          <td className="px-4 py-2.5 text-right text-sky-700 font-medium">{formatINR(d.gross_profit_paise)}</td>
                          <td className="px-4 py-2.5 text-right text-rose-600">{formatINR(d.operating_expenses_paise)}</td>
                          <td className="px-4 py-2.5 text-right font-bold text-emerald-700">{formatINR(d.net_profit_paise)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Service Revenue */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <h3 className="font-bold text-slate-900 text-sm mb-3">Printing & Binding Revenue</h3>
                  {report.byService.length === 0 ? (
                    <p className="text-xs text-slate-500">No service sales in this period.</p>
                  ) : (
                    <div className="space-y-2">
                      {report.byService.map((s) => (
                        <div key={s.item_name} className="flex justify-between text-xs py-1.5 border-b border-slate-100">
                          <span className="font-medium text-slate-800">{s.item_name} ({s.total_qty})</span>
                          <span className="font-bold text-slate-900">{formatINR(s.revenue_paise)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Product Revenue & Profit */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <h3 className="font-bold text-slate-900 text-sm mb-3">Product Sales & Profit</h3>
                  {report.byProduct.length === 0 ? (
                    <p className="text-xs text-slate-500">No product sales in this period.</p>
                  ) : (
                    <div className="space-y-2">
                      {report.byProduct.map((p) => (
                        <div key={p.item_name} className="flex justify-between text-xs py-1.5 border-b border-slate-100">
                          <span className="font-medium text-slate-800">{p.item_name} ({p.total_qty})</span>
                          <span className="text-right">
                            <span className="font-bold text-slate-900">{formatINR(p.revenue_paise)}</span>
                            <span className="ml-2 text-emerald-700 font-semibold">(+{formatINR(p.profit_paise)})</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
