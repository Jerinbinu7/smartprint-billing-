import React, { useEffect, useState } from 'react';
import { Save, Plus } from 'lucide-react';
import { apiFetch, formatINR, paiseToRupees, rupeesToPaise } from '../lib/api.js';

export default function SettingsPage({ user, onSettingsUpdated }) {
  const [settings, setSettings] = useState({
    shop_name: '',
    shop_address: '',
    shop_phone: '',
    shop_gstin: '',
    receipt_footer: '',
    shop_upi_id: '',
    shop_upi_name: '',
  });
  const [services, setServices] = useState([]);
  const [users, setUsers] = useState([]);
  const [savedMsg, setSavedMsg] = useState('');

  // New service
  const [svcName, setSvcName] = useState('');
  const [svcCategory, setSvcCategory] = useState('Printing');
  const [svcPrice, setSvcPrice] = useState('');

  // New user
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPass, setUPass] = useState('');
  const [uRole, setURole] = useState('cashier');

  const isOwner = user.role === 'owner';

  async function loadAll() {
    const [setRes, svcRes] = await Promise.all([apiFetch('/settings'), apiFetch('/services')]);
    setSettings((prev) => ({ ...prev, ...(setRes.settings || {}) }));
    setServices(svcRes.services || []);
    if (isOwner || user.role === 'manager') {
      const uRes = await apiFetch('/users');
      setUsers(uRes.users || []);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleSaveSettings(e) {
    e.preventDefault();
    const res = await apiFetch('/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    setSettings(res.settings);
    onSettingsUpdated(res.settings);
    setSavedMsg('Shop settings saved!');
    setTimeout(() => setSavedMsg(''), 3000);
  }

  async function handleAddService(e) {
    e.preventDefault();
    await apiFetch('/services', {
      method: 'POST',
      body: JSON.stringify({
        name: svcName,
        category: svcCategory,
        pricing_type: 'manual',
        default_price_paise: rupeesToPaise(svcPrice),
      }),
    });
    setSvcName('');
    setSvcPrice('');
    loadAll();
  }

  async function handleAddUser(e) {
    e.preventDefault();
    await apiFetch('/users', {
      method: 'POST',
      body: JSON.stringify({
        name: uName,
        email: uEmail,
        password: uPass,
        role: uRole,
      }),
    });
    setUName('');
    setUEmail('');
    setUPass('');
    loadAll();
  }

  async function handleResetAllData() {
    if (
      !confirm(
        'WARNING: This will permanently delete all products, sales/invoices, purchases, expenses, and stock history to prepare for a new shop. Continue?'
      )
    ) {
      return;
    }
    await apiFetch('/settings/reset-data', { method: 'POST' });
    setSavedMsg('All shop transaction and product data has been reset!');
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Shop Settings & Configuration</h1>
        <p className="text-sm text-slate-500">Configure receipt header, quick service pricing, and staff accounts</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Shop Details */}
        <form onSubmit={handleSaveSettings} className="bg-white p-6 rounded-2xl border border-slate-200 space-y-4">
          <h2 className="font-bold text-slate-900">Shop & Receipt Details</h2>
          {savedMsg && <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs">{savedMsg}</div>}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Shop Name</label>
            <input
              type="text"
              value={settings.shop_name}
              onChange={(e) => setSettings({ ...settings, shop_name: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
            <input
              type="text"
              value={settings.shop_address}
              onChange={(e) => setSettings({ ...settings, shop_address: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input
                type="text"
                value={settings.shop_phone}
                onChange={(e) => setSettings({ ...settings, shop_phone: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN (Optional)</label>
              <input
                type="text"
                value={settings.shop_gstin}
                onChange={(e) => setSettings({ ...settings, shop_gstin: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Receipt Footer</label>
            <input
              type="text"
              value={settings.receipt_footer}
              onChange={(e) => setSettings({ ...settings, receipt_footer: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Shop UPI ID (for Student QR Pay)</label>
              <input
                type="text"
                value={settings.shop_upi_id}
                onChange={(e) => setSettings({ ...settings, shop_upi_id: e.target.value })}
                placeholder="e.g. smartprint@upi"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">UPI Display Name</label>
              <input
                type="text"
                value={settings.shop_upi_name}
                onChange={(e) => setSettings({ ...settings, shop_upi_name: e.target.value })}
                placeholder="e.g. SmartPrint Shop"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
              />
            </div>
          </div>
          {isOwner && (
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold cursor-pointer"
            >
              <Save className="w-4 h-4" />
              Save Settings
            </button>
          )}
        </form>

        {/* Quick Services Configuration */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-4">
          <h2 className="font-bold text-slate-900">Quick Services</h2>
          <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
            {services.map((s) => (
              <div key={s.id} className="py-2 flex items-center justify-between text-sm">
                <div>
                  <p className="font-medium text-slate-900">{s.name}</p>
                  <p className="text-xs text-slate-400">{s.category}</p>
                </div>
                <span className="font-semibold text-slate-700">
                  {s.default_price_paise > 0 ? formatINR(s.default_price_paise) : 'Manual'}
                </span>
              </div>
            ))}
          </div>

          {isOwner && (
            <form onSubmit={handleAddService} className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={svcName}
                onChange={(e) => setSvcName(e.target.value)}
                placeholder="New service name"
                className="px-3 py-2 border border-slate-300 rounded-xl text-xs"
              />
              <input
                type="number"
                step="0.5"
                min="0"
                value={svcPrice}
                onChange={(e) => setSvcPrice(e.target.value)}
                placeholder="Default ₹ (0=manual)"
                className="px-3 py-2 border border-slate-300 rounded-xl text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-3 py-2 bg-indigo-600 text-white rounded-xl text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Service
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Staff Accounts */}
      {isOwner && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-4">
          <h2 className="font-bold text-slate-900">Staff Accounts</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {users.map((u) => (
              <div key={u.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                <p className="font-semibold text-sm text-slate-900">{u.name}</p>
                <p className="text-xs text-slate-500">{u.email}</p>
                <span className="inline-block mt-1.5 text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                  {u.role}
                </span>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddUser} className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-5 gap-2">
            <input
              type="text"
              required
              value={uName}
              onChange={(e) => setUName(e.target.value)}
              placeholder="Staff Name"
              className="px-3 py-2 border border-slate-300 rounded-xl text-xs"
            />
            <input
              type="email"
              required
              value={uEmail}
              onChange={(e) => setUEmail(e.target.value)}
              placeholder="Email"
              className="px-3 py-2 border border-slate-300 rounded-xl text-xs"
            />
            <input
              type="password"
              required
              minLength={6}
              value={uPass}
              onChange={(e) => setUPass(e.target.value)}
              placeholder="Password (min 6)"
              className="px-3 py-2 border border-slate-300 rounded-xl text-xs"
            />
            <select
              value={uRole}
              onChange={(e) => setURole(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
            >
              <option value="cashier">Cashier</option>
              <option value="manager">Manager</option>
              <option value="printing_staff">Printing Staff</option>
            </select>
            <button
              type="submit"
              className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold cursor-pointer"
            >
              Add Staff
            </button>
          </form>
        </div>
      )}

      {isOwner && (
        <div className="bg-rose-50/70 p-6 rounded-2xl border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-bold text-rose-900 text-sm">Reset Shop Data (New Shop Setup)</h2>
            <p className="text-xs text-rose-700 mt-0.5">
              Clears all products, sales, invoices, purchases, expenses, and stock logs while keeping your shop settings & printing price list.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetAllData}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold shrink-0 cursor-pointer"
          >
            Reset All Data
          </button>
        </div>
      )}
    </div>
  );
}
