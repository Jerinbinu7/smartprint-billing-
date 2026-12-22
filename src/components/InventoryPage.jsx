import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownUp, PlusCircle, History, X } from 'lucide-react';
import { apiFetch, formatINR, paiseToRupees, rupeesToPaise } from '../lib/api.js';

export default function InventoryPage({ user }) {
  const [tab, setTab] = useState('stock'); // 'stock' | 'history'
  const [products, setProducts] = useState([]);
  const [summary, setSummary] = useState(null);
  const [movements, setMovements] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [lowStockOnly, setLowStockOnly] = useState(false);

  // Stock adjustment modal
  const [adjProduct, setAdjProduct] = useState(null);
  const [adjType, setAdjType] = useState('adjustment_add');
  const [adjQty, setAdjQty] = useState('1');
  const [adjNote, setAdjNote] = useState('');

  // Purchase modal
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [purSupplier, setPurSupplier] = useState('');
  const [purRef, setPurRef] = useState('');
  const [purProductId, setPurProductId] = useState('');
  const [purQty, setPurQty] = useState('10');
  const [purCost, setPurCost] = useState('');

  const canManage = user.role === 'owner' || user.role === 'manager';

  async function loadData() {
    const [invRes, histRes, supRes] = await Promise.all([
      apiFetch('/inventory'),
      apiFetch('/inventory/history?limit=100'),
      apiFetch('/suppliers'),
    ]);
    setProducts(invRes.products || []);
    setSummary(invRes.summary);
    setMovements(histRes.movements || []);
    setSuppliers(supRes.suppliers || []);
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleAdjustment(e) {
    e.preventDefault();
    if (!adjProduct) return;
    await apiFetch('/inventory/adjustment', {
      method: 'POST',
      body: JSON.stringify({
        product_id: adjProduct.id,
        adjustment_type: adjType,
        quantity: parseInt(adjQty, 10) || 1,
        note: adjNote,
      }),
    });
    setAdjProduct(null);
    setAdjQty('1');
    setAdjNote('');
    loadData();
  }

  function openPurchase() {
    const first = products[0];
    setPurProductId(first ? String(first.id) : '');
    setPurCost(first ? paiseToRupees(first.purchase_price_paise) : '');
    setPurQty('10');
    setPurRef('');
    setPurSupplier(suppliers[0]?.id ? String(suppliers[0].id) : '');
    setPurchaseOpen(true);
  }

  async function handlePurchase(e) {
    e.preventDefault();
    await apiFetch('/inventory/purchase', {
      method: 'POST',
      body: JSON.stringify({
        supplier_id: purSupplier ? Number(purSupplier) : null,
        invoice_ref: purRef,
        payment_method: 'cash',
        record_expense: true,
        items: [
          {
            product_id: Number(purProductId),
            quantity: parseInt(purQty, 10) || 1,
            unit_cost_paise: rupeesToPaise(purCost),
          },
        ],
      }),
    });
    setPurchaseOpen(false);
    loadData();
  }

  const displayedProducts = lowStockOnly
    ? products.filter((p) => p.current_stock <= p.minimum_stock)
    : products;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Inventory & Stock</h1>
          <p className="text-sm text-slate-500">Track stock levels, purchases, and movement logs</p>
        </div>
        {canManage && (
          <button
            onClick={openPurchase}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            Record Stock Purchase
          </button>
        )}
      </div>

      {/* Summary Cards */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <p className="text-xs text-slate-500">Active Products</p>
            <p className="text-xl font-bold text-slate-900 mt-1">{summary.totalItems}</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <p className="text-xs text-slate-500">Total Stock Units</p>
            <p className="text-xl font-bold text-slate-900 mt-1">{summary.totalUnits}</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <p className="text-xs text-slate-500">Stock Cost Valuation</p>
            <p className="text-xl font-bold text-slate-900 mt-1">{formatINR(summary.totalCostValuePaise)}</p>
          </div>
          <div
            onClick={() => setLowStockOnly(!lowStockOnly)}
            className={`p-4 rounded-2xl border cursor-pointer transition ${
              summary.lowStockCount > 0
                ? 'bg-amber-50 border-amber-200'
                : 'bg-white border-slate-200'
            }`}
          >
            <p className="text-xs text-amber-800 font-medium flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" /> Low Stock Alerts
            </p>
            <p className="text-xl font-bold text-amber-900 mt-1">{summary.lowStockCount}</p>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center justify-between">
        <div className="flex gap-2">
          <button
            onClick={() => setTab('stock')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
              tab === 'stock' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            Current Stock
          </button>
          <button
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
              tab === 'history' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            <History className="w-4 h-4" />
            Movement History
          </button>
        </div>

        {tab === 'stock' && (
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => setLowStockOnly(e.target.checked)}
              className="rounded"
            />
            Show Low Stock Only
          </label>
        )}
      </div>

      {tab === 'stock' ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Product</th>
                <th className="px-4 py-3 font-semibold">SKU</th>
                <th className="px-4 py-3 font-semibold text-right">Current Stock</th>
                <th className="px-4 py-3 font-semibold text-right">Min Stock</th>
                <th className="px-4 py-3 font-semibold text-right">Stock Value</th>
                {canManage && <th className="px-4 py-3 font-semibold text-right">Adjust</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedProducts.map((p) => {
                const isLow = p.current_stock <= p.minimum_stock;
                return (
                  <tr key={p.id} className={isLow ? 'bg-amber-50/40' : 'hover:bg-slate-50'}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{p.name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{p.sku}</td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${
                          isLow ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {p.current_stock} {p.unit}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-500">{p.minimum_stock}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800">
                      {formatINR(p.stock_cost_value_paise)}
                    </td>
                    {canManage && (
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => setAdjProduct(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          <ArrowDownUp className="w-3.5 h-3.5" />
                          Adjust
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Date & Time</th>
                <th className="px-4 py-3 font-semibold">Product</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold text-right">Qty</th>
                <th className="px-4 py-3 font-semibold text-right">Before → After</th>
                <th className="px-4 py-3 font-semibold">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {movements.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 text-xs text-slate-500">{m.created_at}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{m.product_name}</td>
                  <td className="px-4 py-2.5">
                    <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                      {m.movement_type.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold">{m.quantity}</td>
                  <td className="px-4 py-2.5 text-right text-xs text-slate-600">
                    {m.previous_stock} → {m.new_stock}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">{m.note || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Adjust Stock Modal */}
      {adjProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Adjust Stock: {adjProduct.name}</h3>
              <button onClick={() => setAdjProduct(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAdjustment} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Adjustment Type</label>
                <select
                  value={adjType}
                  onChange={(e) => setAdjType(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                >
                  <option value="adjustment_add">Add Stock (+)</option>
                  <option value="adjustment_reduce">Reduce Stock (-)</option>
                  <option value="damaged">Damaged / Spoiled (-)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Quantity</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={adjQty}
                  onChange={(e) => setAdjQty(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reason / Note</label>
                <input
                  type="text"
                  value={adjNote}
                  onChange={(e) => setAdjNote(e.target.value)}
                  placeholder="Optional note"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAdjProduct(null)} className="px-4 py-2 text-sm text-slate-600 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 bg-slate-900 text-white rounded-xl text-sm font-semibold cursor-pointer">
                  Save Adjustment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Purchase Modal */}
      {purchaseOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Record Stock Purchase</h3>
              <button onClick={() => setPurchaseOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePurchase} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Product</label>
                <select
                  value={purProductId}
                  onChange={(e) => {
                    setPurProductId(e.target.value);
                    const p = products.find((x) => String(x.id) === e.target.value);
                    if (p) setPurCost(paiseToRupees(p.purchase_price_paise));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Quantity Purchased</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={purQty}
                    onChange={(e) => setPurQty(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unit Cost (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={purCost}
                    onChange={(e) => setPurCost(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Supplier</label>
                  <select
                    value={purSupplier}
                    onChange={(e) => setPurSupplier(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    <option value="">None</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Bill Ref</label>
                  <input
                    type="text"
                    value={purRef}
                    onChange={(e) => setPurRef(e.target.value)}
                    placeholder="INV-102"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPurchaseOpen(false)} className="px-4 py-2 text-sm text-slate-600 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 bg-slate-900 text-white rounded-xl text-sm font-semibold cursor-pointer">
                  Save Purchase & Add Stock
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
