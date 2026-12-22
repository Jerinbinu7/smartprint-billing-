import React, { useEffect, useState } from 'react';
import {
  IndianRupee,
  TrendingUp,
  AlertTriangle,
  Clock,
  Receipt,
  Plus,
  Zap,
  Package,
  Wallet,
  BarChart3,
  ArrowUpRight,
} from 'lucide-react';
import { apiFetch, formatINR } from '../lib/api.js';

const RANGES = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: 'month', label: 'Current Month' },
  { id: 'custom', label: 'Custom' },
];

export default function DashboardPage({ onNavigate, onViewReceipt }) {
  const [range, setRange] = useState('today');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  async function loadOverview() {
    setLoading(true);
    try {
      const params = new URLSearchParams({ range });
      if (range === 'custom' && customFrom && customTo) {
        params.set('from', customFrom);
        params.set('to', customTo);
      }
      const res = await apiFetch(`/dashboard/overview?${params.toString()}`);
      setData(res);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (range !== 'custom' || (customFrom && customTo)) {
      loadOverview();
    }
  }, [range, customFrom, customTo]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Shop Dashboard</h1>
          <p className="text-sm text-slate-500">Live overview of billing, stock, and shop finances</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 shadow-xs">
          {RANGES.map((r) => (
            <button
              key={r.id}
              onClick={() => setRange(r.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                range === r.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {range === 'custom' && (
        <div className="flex flex-wrap items-center gap-3 bg-white p-3 rounded-xl border border-slate-200">
          <label className="text-xs font-medium text-slate-600">
            From:
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="ml-2 px-2.5 py-1 border border-slate-300 rounded-lg text-xs"
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            To:
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="ml-2 px-2.5 py-1 border border-slate-300 rounded-lg text-xs"
            />
          </label>
        </div>
      )}

      {/* Quick Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'New POS Bill', icon: Plus, tab: 'pos', color: 'bg-sky-600 hover:bg-sky-700 text-white' },
          { label: 'Quick Service', icon: Zap, tab: 'pos', color: 'bg-indigo-600 hover:bg-indigo-700 text-white' },
          { label: 'Add Product', icon: Package, tab: 'products', color: 'bg-white hover:bg-slate-50 text-slate-800 border border-slate-200' },
          { label: 'Add Stock', icon: ArrowUpRight, tab: 'inventory', color: 'bg-white hover:bg-slate-50 text-slate-800 border border-slate-200' },
          { label: 'Add Expense', icon: Wallet, tab: 'expenses', color: 'bg-white hover:bg-slate-50 text-slate-800 border border-slate-200' },
          { label: 'View Reports', icon: BarChart3, tab: 'reports', color: 'bg-white hover:bg-slate-50 text-slate-800 border border-slate-200' },
        ].map((act) => {
          const Icon = act.icon;
          return (
            <button
              key={act.label}
              onClick={() => onNavigate(act.tab)}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer ${act.color}`}
            >
              <Icon className="w-4 h-4" />
              {act.label}
            </button>
          );
        })}
      </div>

      {/* KPI Cards */}
      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-28 bg-white rounded-2xl border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <KpiCard
              title="Today's Sales & Profit"
              value={formatINR(data.today.revenue_paise)}
              sub={`${data.today.bill_count} bills • Net Profit ${formatINR(data.today.net_profit_paise)}`}
              icon={IndianRupee}
              accent="bg-emerald-50 text-emerald-600"
            />
            <KpiCard
              title="Monthly Revenue"
              value={formatINR(data.month.revenue_paise)}
              sub={`${data.month.bill_count} bills this month`}
              icon={TrendingUp}
              accent="bg-sky-50 text-sky-600"
            />
            <KpiCard
              title="Period Net Profit"
              value={formatINR(data.selectedRange.net_profit_paise)}
              sub={`Gross ${formatINR(data.selectedRange.gross_profit_paise)} − OpEx ${formatINR(data.selectedRange.operating_expenses_paise)}`}
              icon={Wallet}
              accent="bg-indigo-50 text-indigo-600"
            />
            <KpiCard
              title="Period Bills"
              value={String(data.selectedRange.bill_count)}
              sub={`${data.range.fromDate} to ${data.range.toDate}`}
              icon={Receipt}
              accent="bg-slate-100 text-slate-700"
            />
            <KpiCard
              title="Low Stock Alerts"
              value={String(data.lowStockCount)}
              sub="Products at or below min stock"
              icon={AlertTriangle}
              accent={data.lowStockCount > 0 ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-600'}
              onClick={() => onNavigate('inventory')}
            />
            <KpiCard
              title="Pending Payments"
              value={formatINR(data.pendingPayments.total_paise)}
              sub={`${data.pendingPayments.cnt} unpaid bills`}
              icon={Clock}
              accent={data.pendingPayments.cnt > 0 ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-600'}
              onClick={() => onNavigate('invoices')}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Recent Bills */}
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <h2 className="font-semibold text-slate-900 text-sm">Recent Bills</h2>
                <button
                  onClick={() => onNavigate('invoices')}
                  className="text-xs font-medium text-sky-600 hover:text-sky-700 cursor-pointer"
                >
                  View all →
                </button>
              </div>
              {data.recentSales.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No bills recorded yet. Start by creating a POS bill or quick service bill.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.recentSales.map((s) => (
                    <div
                      key={s.id}
                      onClick={() => onViewReceipt(s.id)}
                      className="px-5 py-3 flex items-center justify-between hover:bg-slate-50 cursor-pointer transition"
                    >
                      <div>
                        <p className="text-sm font-medium text-slate-900">{s.invoice_number}</p>
                        <p className="text-xs text-slate-500">
                          {s.customer_name || 'Walk-in Customer'} • {s.created_at}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-semibold text-slate-900">{formatINR(s.total_paise)}</p>
                        <span
                          className={`inline-block text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full ${
                            s.payment_status === 'paid'
                              ? 'bg-emerald-50 text-emerald-700'
                              : s.payment_status === 'pending'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {s.payment_method} • {s.payment_status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Payment Breakdown */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="font-semibold text-slate-900 text-sm">Payment Breakdown (Period)</h2>
              </div>
              <div className="p-5 space-y-3">
                {data.paymentBreakdown.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-6">No paid transactions in this period.</p>
                ) : (
                  data.paymentBreakdown.map((pm) => (
                    <div key={pm.payment_method} className="flex items-center justify-between p-3 rounded-xl bg-slate-50">
                      <div>
                        <p className="text-xs font-semibold uppercase text-slate-700">{pm.payment_method}</p>
                        <p className="text-xs text-slate-500">{pm.count} transactions</p>
                      </div>
                      <p className="text-sm font-bold text-slate-900">{formatINR(pm.total_paise)}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function KpiCard({ title, value, sub, icon: Icon, accent, onClick }) {
  return (
    <div
      onClick={onClick}
      className={`bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex items-start justify-between ${
        onClick ? 'cursor-pointer hover:border-slate-300 transition' : ''
      }`}
    >
      <div>
        <p className="text-xs font-medium text-slate-500">{title}</p>
        <p className="text-2xl font-bold text-slate-900 mt-1">{value}</p>
        <p className="text-xs text-slate-500 mt-1">{sub}</p>
      </div>
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${accent}`}>
        <Icon className="w-5 h-5" />
      </div>
    </div>
  );
}
