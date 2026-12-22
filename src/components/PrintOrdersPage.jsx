import React, { useEffect, useState } from 'react';
import {
  Printer,
  Download,
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
  Search,
  Receipt,
  FileText,
} from 'lucide-react';
import { apiFetch, formatINR } from '../lib/api.js';

const STATUS_TABS = [
  { id: 'all', label: 'All Orders' },
  { id: 'queued', label: 'Queued (Paid)' },
  { id: 'printing', label: 'Printing' },
  { id: 'ready', label: 'Ready for Pickup' },
  { id: 'completed', label: 'Completed' },
];

const STATUS_STYLE = {
  queued: 'bg-amber-100 text-amber-800 border-amber-200',
  printing: 'bg-sky-100 text-sky-800 border-sky-200',
  ready: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  completed: 'bg-slate-100 text-slate-700 border-slate-200',
  cancelled: 'bg-rose-100 text-rose-700 border-rose-200',
};

export default function PrintOrdersPage({ onViewReceipt, onOpenStudentPortal, onCountsChange }) {
  const [orders, setOrders] = useState([]);
  const [counts, setCounts] = useState({ queued: 0, printing: 0, ready: 0, completed: 0, total: 0 });
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const studentPortalUrl = `${window.location.origin}/student`;

  async function loadOrders() {
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const res = await apiFetch(`/print-orders?${params.toString()}`);
      setOrders(res.orders || []);
      const c = res.counts || { queued: 0, printing: 0, ready: 0, completed: 0, total: 0 };
      setCounts(c);
      onCountsChange?.(c);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOrders();
    const timer = setInterval(loadOrders, 15000);
    return () => clearInterval(timer);
  }, [statusFilter, search]);

  async function updateStatus(orderId, nextStatus) {
    await apiFetch(`/print-orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ order_status: nextStatus }),
    });
    loadOrders();
  }

  function copyPortalLink() {
    navigator.clipboard?.writeText(studentPortalUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Student Print Orders</h1>
          <p className="text-sm text-slate-500">
            Online paid print orders uploaded by students from classrooms
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={copyPortalLink}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied Link!' : 'Copy Classroom Link'}
          </button>
          <button
            onClick={onOpenStudentPortal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Student Portal
          </button>
          <button
            onClick={loadOrders}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((t) => {
            const count = t.id === 'all' ? counts.total : counts[t.id] || 0;
            const active = statusFilter === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setStatusFilter(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t.label} ({count})
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order #, student, class, file..."
            className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-xl text-xs"
          />
        </div>
      </div>

      {/* Orders List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-400">
          Loading print orders...
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <Printer className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">No print orders found</p>
          <p className="text-xs text-slate-400">
            Share <span className="font-mono text-slate-600">{studentPortalUrl}</span> with students to start receiving orders.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <div
              key={order.id}
              className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-2 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-900 text-sm">{order.order_number}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                      STATUS_STYLE[order.order_status] || STATUS_STYLE.queued
                    }`}
                  >
                    {order.order_status.toUpperCase()}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    PAID ONLINE • {formatINR(order.total_paise)}
                  </span>
                  <span className="text-xs text-slate-400">{order.created_at}</span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span>
                    <strong className="text-slate-900">{order.student_name}</strong>
                    {order.classroom ? ` • ${order.classroom}` : ''}
                    {order.roll_number ? ` • Roll: ${order.roll_number}` : ''}
                  </span>
                  {order.student_phone && <span>Ph: {order.student_phone}</span>}
                  {order.payment_ref && <span className="font-mono text-slate-500">Ref: {order.payment_ref}</span>}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs bg-slate-50 px-3 py-2 rounded-xl border border-slate-100">
                  <FileText className="w-4 h-4 text-sky-600 shrink-0" />
                  <span className="font-semibold text-slate-900 truncate max-w-xs">{order.original_filename}</span>
                  <span className="text-slate-500">•</span>
                  <span className="text-slate-700">
                    {order.print_service_name} ({order.page_count} pages × {order.copies} copies,{' '}
                    {order.sides === 'double' ? 'Double-sided' : 'Single-sided'})
                  </span>
                  {order.binding_service_name && (
                    <>
                      <span className="text-slate-500">•</span>
                      <span className="font-medium text-indigo-700">+ {order.binding_service_name}</span>
                    </>
                  )}
                </div>

                {order.notes && (
                  <p className="text-xs text-amber-800 bg-amber-50 px-2.5 py-1 rounded-lg inline-block">
                    Note: {order.notes}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={`/api/v1/print-orders/${order.id}/file`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-semibold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Open & Print
                </a>
                <a
                  href={`/api/v1/print-orders/${order.id}/file?download=1`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </a>
                {order.sale_id && (
                  <button
                    onClick={() => onViewReceipt(order.sale_id)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    {order.invoice_number || 'Receipt'}
                  </button>
                )}

                {order.order_status === 'queued' && (
                  <button
                    onClick={() => updateStatus(order.id, 'printing')}
                    className="px-3 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Start Printing
                  </button>
                )}
                {order.order_status === 'printing' && (
                  <button
                    onClick={() => updateStatus(order.id, 'ready')}
                    className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Mark Ready
                  </button>
                )}
                {order.order_status === 'ready' && (
                  <button
                    onClick={() => updateStatus(order.id, 'completed')}
                    className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Mark Picked Up
                  </button>
                )}

                <select
                  value={order.order_status}
                  onChange={(e) => updateStatus(order.id, e.target.value)}
                  className="px-2.5 py-2 border border-slate-300 rounded-xl text-xs bg-white"
                  title="Change status"
                >
                  <option value="queued">Queued</option>
                  <option value="printing">Printing</option>
                  <option value="ready">Ready</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
