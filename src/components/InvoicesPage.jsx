import React, { useEffect, useState } from 'react';
import { Search, Receipt, CheckCircle, RotateCcw } from 'lucide-react';
import { apiFetch, formatINR } from '../lib/api.js';

export default function InvoicesPage({ user, onViewReceipt }) {
  const [sales, setSales] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const canRefund = user.role === 'owner' || user.role === 'manager';

  async function loadSales() {
    const params = new URLSearchParams({ limit: '150' });
    if (search) params.set('search', search);
    if (statusFilter) params.set('payment_status', statusFilter);
    const res = await apiFetch(`/sales?${params.toString()}`);
    setSales(res.sales || []);
  }

  useEffect(() => {
    loadSales();
  }, [search, statusFilter]);

  async function markPaid(sale) {
    await apiFetch(`/sales/${sale.id}/pay`, {
      method: 'PATCH',
      body: JSON.stringify({ payment_method: 'cash' }),
    });
    loadSales();
  }

  async function handleRefund(sale) {
    if (!confirm(`Refund ${sale.invoice_number} and restore product stock?`)) return;
    await apiFetch(`/sales/${sale.id}/refund`, { method: 'POST' });
    loadSales();
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Billing History & Invoices</h1>
        <p className="text-sm text-slate-500">Search invoices, print receipts, settle pending bills, or issue refunds</p>
      </div>

      <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice #, customer name, or mobile..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
        >
          <option value="">All Statuses</option>
          <option value="paid">Paid</option>
          <option value="pending">Pending</option>
          <option value="refunded">Refunded</option>
        </select>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Invoice #</th>
              <th className="px-4 py-3 font-semibold">Date & Time</th>
              <th className="px-4 py-3 font-semibold">Customer</th>
              <th className="px-4 py-3 font-semibold">Type</th>
              <th className="px-4 py-3 font-semibold">Payment</th>
              <th className="px-4 py-3 font-semibold text-right">Total</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sales.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  No invoices found.
                </td>
              </tr>
            ) : (
              sales.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900">{s.invoice_number}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{s.created_at}</td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    {s.customer_name || 'Walk-in'}
                    {s.customer_phone ? ` (${s.customer_phone})` : ''}
                  </td>
                  <td className="px-4 py-3 text-xs uppercase text-slate-500">
                    {s.sale_type.replace('_', ' ')} ({s.item_count})
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase ${
                        s.payment_status === 'paid'
                          ? 'bg-emerald-50 text-emerald-700'
                          : s.payment_status === 'pending'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {s.payment_method} • {s.payment_status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-slate-900">
                    {formatINR(s.total_paise)}
                  </td>
                  <td className="px-4 py-3 text-right space-x-1">
                    <button
                      onClick={() => onViewReceipt(s.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      Receipt
                    </button>
                    {s.payment_status === 'pending' && (
                      <button
                        onClick={() => markPaid(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-xs font-medium text-emerald-700 cursor-pointer"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        Mark Paid
                      </button>
                    )}
                    {canRefund && s.payment_status !== 'refunded' && (
                      <button
                        onClick={() => handleRefund(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-xs font-medium text-rose-700 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Refund
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
