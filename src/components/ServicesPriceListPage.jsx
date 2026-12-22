import React, { useEffect, useState } from 'react';
import { Plus, Edit2, Trash2, X, Printer } from 'lucide-react';
import { apiFetch, formatINR, paiseToRupees, rupeesToPaise } from '../lib/api.js';

const SERVICE_CATEGORIES = ['Printing', 'Photocopy', 'Binding', 'Finishing', 'Scanning', 'Custom'];
const PRICING_TYPES = [
  { id: 'per_page', label: 'Per Page' },
  { id: 'fixed', label: 'Fixed Job Rate' },
  { id: 'manual', label: 'Manual Amount' },
  { id: 'per_copy', label: 'Per Copy' },
  { id: 'custom', label: 'Custom' },
];

export default function ServicesPriceListPage() {
  const [services, setServices] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    name: '',
    category: 'Printing',
    pricing_type: 'per_page',
    default_price: '',
  });

  async function loadServices() {
    const res = await apiFetch('/services');
    setServices(res.services || []);
  }

  useEffect(() => {
    loadServices();
  }, []);

  function openCreate() {
    setEditing(null);
    setForm({ name: '', category: 'Printing', pricing_type: 'per_page', default_price: '' });
    setModalOpen(true);
  }

  function openEdit(svc) {
    setEditing(svc);
    setForm({
      name: svc.name,
      category: svc.category,
      pricing_type: svc.pricing_type,
      default_price: paiseToRupees(svc.default_price_paise),
    });
    setModalOpen(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    const payload = {
      name: form.name.trim(),
      category: form.category,
      pricing_type: form.pricing_type,
      default_price_paise: rupeesToPaise(form.default_price || 0),
    };
    if (editing) {
      await apiFetch(`/services/${editing.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    } else {
      await apiFetch('/services', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    setModalOpen(false);
    loadServices();
  }

  async function handleDelete(svc) {
    if (!confirm(`Delete "${svc.name}" from printing price list?`)) return;
    await apiFetch(`/services/${svc.id}`, { method: 'DELETE' });
    loadServices();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Printing & Binding Price List</h1>
          <p className="text-sm text-slate-500">
            Configure all printing, photocopy, spiral binding, hard binding, and lamination rates
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add Printing / Binding Service
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Service Name</th>
              <th className="px-4 py-3 font-semibold">Category</th>
              <th className="px-4 py-3 font-semibold">Pricing Type</th>
              <th className="px-4 py-3 font-semibold text-right">Default Price</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {services.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-semibold text-slate-900 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                    <Printer className="w-4 h-4" />
                  </div>
                  {s.name}
                </td>
                <td className="px-4 py-3">
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    {s.category}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs uppercase text-slate-500">
                  {s.pricing_type.replace('_', ' ')}
                </td>
                <td className="px-4 py-3 text-right font-bold text-slate-900">
                  {s.default_price_paise > 0 ? formatINR(s.default_price_paise) : 'Manual'}
                </td>
                <td className="px-4 py-3 text-right space-x-1">
                  <button
                    onClick={() => openEdit(s)}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(s)}
                    className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">
                {editing ? 'Edit Service Rate' : 'Add Printing / Binding Service'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Service Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. A4 Colour Print (Single Side)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    {SERVICE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Pricing Type</label>
                  <select
                    value={form.pricing_type}
                    onChange={(e) => setForm({ ...form, pricing_type: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    {PRICING_TYPES.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Default Price (₹, 0 = Manual)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={form.default_price}
                  onChange={(e) => setForm({ ...form, default_price: e.target.value })}
                  placeholder="e.g. 2 or 40"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm text-slate-600 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 bg-indigo-600 text-white rounded-xl text-sm font-semibold cursor-pointer">
                  {editing ? 'Update Service' : 'Save Service'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
