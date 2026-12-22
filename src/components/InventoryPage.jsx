import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownUp, PlusCircle, History, X, Plus, Trash2 } from 'lucide-react';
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

  // Multi-item Purchase Bill modal
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [purSupplier, setPurSupplier] = useState('');
  const [purRef, setPurRef] = useState('');
  const [purItems, setPurItems] = useState([]);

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
    setPurItems(
      first
        ? [{ product_id: String(first.id), quantity: '10', unit_cost: paiseToRupees(first.purchase_price_paise) }]
        : []
    );
    setPurRef('');
    setPurSupplier(suppliers[0]?.id ? String(suppliers[0].id) : '');
    setPurchaseOpen(true);
  }

  function addPurchaseRow() {
    const first = products[0];
    if (!first) return;
    setPurItems((prev) => [
      ...prev,
      { product_id: String(first.id), quantity: '10', unit_cost: paiseToRupees(first.purchase_price_paise) },
    ]);
  }

  async function handlePurchase(e) {
    e.preventDefault();
    if (purItems.length === 0) return;
    await apiFetch('/inventory/purchase', {
      method: 'POST',
      body: JSON.stringify({
        supplier_id: purSupplier ? Number(purSupplier) : null,
        invoice_ref: purRef,
        payment_method: 'cash',
        record_expense: true,
        items: purItems.map((row) => ({
          product_id: Number(row.product_id),
          quantity: parseInt(row.quantity, 10) || 1,
          unit_cost_paise: rupeesToPaise(row.unit_cost),
        })),
      }),
    });
    setPurchaseOpen(false);
    loadData();
  }

  const purchaseTotalPaise = purItems.reduce(
    (sum, r) => sum + (parseInt(r.quantity, 10) || 0) * rupeesToPaise(r.unit_cost),
    0
  );

  const displayedProducts = lowStockOnly
    ? products.filter((p) => p.current_stock <= p.minimum_stock)
    : products;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Inventory & Stock</h1>
          <p className="text-sm text-slate-500">Track stock levels, multi-item supplier purchases, and movement logs</p>
        </div>
        {canManage && products.length > 0 && (
          <button
            onClick={openPurchase}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            Record Purchase Bill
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
              {displayedProducts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    No inventory items yet. Add products first from the Products tab.
                  </td>
                </tr>
              ) : (
                displayedProducts.map((p) => {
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
                })
              )}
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

      {/* Multi-Item Purchase Bill Modal */}
      {purchaseOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Record Multi-Item Purchase Bill</h3>
              <button onClick={() => setPurchaseOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePurchase} className="space-y-4 flex-1 overflow-y-auto">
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

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">Purchased Items</label>
                  <button
                    type="button"
                    onClick={addPurchaseRow}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Row
                  </button>
                </div>

                {purItems.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={row.product_id}
                      onChange={(e) => {
                        const val = e.target.value;
                        const p = products.find((x) => String(x.id) === val);
                        setPurItems((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, product_id: val, unit_cost: p ? paiseToRupees(p.purchase_price_paise) : item.unit_cost }
                              : item
                          )
                        );
                      }}
                      className="col-span-6 px-2.5 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="1"
                      required
                      placeholder="Qty"
                      value={row.quantity}
                      onChange={(e) =>
                        setPurItems((prev) => prev.map((it, i) => (i === idx ? { ...it, quantity: e.target.value } : it)))
                      }
                      className="col-span-2 px-2.5 py-2 border border-slate-300 rounded-lg text-xs"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      placeholder="Cost ₹"
                      value={row.unit_cost}
                      onChange={(e) =>
                        setPurItems((prev) => prev.map((it, i) => (i === idx ? { ...it, unit_cost: e.target.value } : it)))
                      }
                      className="col-span-3 px-2.5 py-2 border border-slate-300 rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setPurItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="col-span-1 text-slate-400 hover:text-rose-600 flex justify-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-200">
                <span className="text-sm font-bold text-slate-900">
                  Total Purchase: {formatINR(purchaseTotalPaise)}
                </span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setPurchaseOpen(false)} className="px-4 py-2 text-sm text-slate-600 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" className="px-5 py-2 bg-slate-900 text-white rounded-xl text-sm font-semibold cursor-pointer">
                    Save Purchase & Add Stock
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
