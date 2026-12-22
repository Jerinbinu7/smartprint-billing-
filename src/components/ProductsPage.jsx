import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  X,
  Package,
  Upload,
  Barcode,
  Download,
  CheckCircle2,
} from 'lucide-react';
import { apiFetch, formatINR, paiseToRupees, rupeesToPaise } from '../lib/api.js';

function parseCsvText(text) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const splitLine = (line) =>
    line.split(delimiter).map((cell) => cell.trim().replace(/^"|"$/g, ''));

  const firstCells = splitLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader =
    firstCells.includes('name') ||
    firstCells.includes('product name') ||
    firstCells.includes('sellingprice') ||
    firstCells.includes('selling price');

  const dataLines = hasHeader ? lines.slice(1) : lines;
  return dataLines
    .map((line) => {
      const cols = splitLine(line);
      if (!cols[0]) return null;
      return {
        name: cols[0] || '',
        sku: cols[1] || '',
        barcode: cols[2] || '',
        category_name: cols[3] || '',
        purchase_price_paise: rupeesToPaise(cols[4] || 0),
        selling_price_paise: rupeesToPaise(cols[5] || 0),
        current_stock: parseInt(cols[6] || '0', 10) || 0,
        minimum_stock: parseInt(cols[7] || '5', 10) || 5,
        unit: cols[8] || 'pcs',
      };
    })
    .filter(Boolean);
}

export default function ProductsPage({ user }) {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');

  // Bulk CSV Import
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkPreview, setBulkPreview] = useState([]);
  const [bulkResult, setBulkResult] = useState(null);
  const [bulkLoading, setBulkLoading] = useState(false);

  // Supermarket Barcode Quick Entry
  const [scanOpen, setScanOpen] = useState(false);
  const [scanCode, setScanCode] = useState('');
  const [scanMatched, setScanMatched] = useState(null);
  const [scanForm, setScanForm] = useState({
    name: '',
    category_id: '',
    purchase_price: '',
    selling_price: '',
    qty: '1',
    unit: 'pcs',
  });
  const [scanLog, setScanLog] = useState([]);
  const scanInputRef = useRef(null);

  const [form, setForm] = useState({
    name: '',
    sku: '',
    barcode: '',
    category_id: '',
    purchase_price: '',
    total_price: '',
    selling_price: '',
    current_stock: '1',
    minimum_stock: '5',
    unit: 'pcs',
    supplier_id: '',
  });

  const canEdit = user.role === 'owner' || user.role === 'manager';

  async function loadAll() {
    try {
      const params = new URLSearchParams({ active_only: '1' });
      if (search) params.set('search', search);
      if (categoryFilter) params.set('category_id', categoryFilter);

      const [pRes, cRes, sRes] = await Promise.all([
        apiFetch(`/products?${params.toString()}`),
        apiFetch('/categories'),
        apiFetch('/suppliers'),
      ]);
      setProducts(pRes.products || []);
      setCategories(cRes.categories || []);
      setSuppliers(sRes.suppliers || []);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, [search, categoryFilter]);

  function openCreate() {
    setEditing(null);
    setForm({
      name: '',
      sku: `SKU-${Date.now().toString().slice(-5)}`,
      barcode: '',
      category_id: categories[0]?.id ? String(categories[0].id) : '',
      purchase_price: '',
      total_price: '',
      selling_price: '',
      current_stock: '1',
      minimum_stock: '5',
      unit: 'pcs',
      supplier_id: suppliers[0]?.id ? String(suppliers[0].id) : '',
    });
    setError('');
    setModalOpen(true);
  }

  function openEdit(p) {
    setEditing(p);
    const unitRs = paiseToRupees(p.purchase_price_paise);
    const totalPaise = (p.purchase_price_paise || 0) * (p.current_stock || 0);
    setForm({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode || '',
      category_id: p.category_id ? String(p.category_id) : '',
      purchase_price: unitRs,
      total_price: totalPaise > 0 ? paiseToRupees(totalPaise) : '',
      selling_price: paiseToRupees(p.selling_price_paise),
      current_stock: String(p.current_stock),
      minimum_stock: String(p.minimum_stock),
      unit: p.unit,
      supplier_id: p.supplier_id ? String(p.supplier_id) : '',
    });
    setError('');
    setModalOpen(true);
  }

  function formatCalcRs(val) {
    if (!Number.isFinite(val) || val < 0) return '';
    return val.toFixed(2).replace(/\.00$/, '');
  }

  function handleQtyChange(val) {
    const qty = parseFloat(val);
    const unit = parseFloat(form.purchase_price);
    const total = parseFloat(form.total_price);
    let nextTotal = form.total_price;
    let nextUnit = form.purchase_price;
    if (!Number.isNaN(qty) && qty >= 0) {
      if (!Number.isNaN(unit) && form.purchase_price !== '') {
        nextTotal = formatCalcRs(qty * unit);
      } else if (!Number.isNaN(total) && qty > 0 && form.total_price !== '') {
        nextUnit = formatCalcRs(total / qty);
      }
    }
    setForm({ ...form, current_stock: val, total_price: nextTotal, purchase_price: nextUnit });
  }

  function handleUnitPriceChange(val) {
    const unit = parseFloat(val);
    const qty = parseFloat(form.current_stock);
    const nextTotal =
      val !== '' && !Number.isNaN(unit) && !Number.isNaN(qty) && qty >= 0
        ? formatCalcRs(qty * unit)
        : '';
    setForm({ ...form, purchase_price: val, total_price: nextTotal });
  }

  function handleTotalPriceChange(val) {
    const total = parseFloat(val);
    const qty = parseFloat(form.current_stock);
    const nextUnit =
      val !== '' && !Number.isNaN(total) && !Number.isNaN(qty) && qty > 0
        ? formatCalcRs(total / qty)
        : '';
    setForm({ ...form, total_price: val, purchase_price: nextUnit });
  }

  async function handleSave(e) {
    e.preventDefault();
    setError('');
    const payload = {
      name: form.name.trim(),
      sku: form.sku.trim(),
      barcode: form.barcode.trim(),
      category_id: form.category_id ? Number(form.category_id) : null,
      purchase_price_paise: rupeesToPaise(form.purchase_price),
      selling_price_paise: rupeesToPaise(form.selling_price),
      current_stock: parseInt(form.current_stock, 10) || 0,
      minimum_stock: parseInt(form.minimum_stock, 10) || 0,
      unit: form.unit.trim() || 'pcs',
      supplier_id: form.supplier_id ? Number(form.supplier_id) : null,
    };

    try {
      if (editing) {
        await apiFetch(`/products/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeactivate(p) {
    if (!confirm(`Deactivate "${p.name}"?`)) return;
    try {
      await apiFetch(`/products/${p.id}`, { method: 'DELETE' });
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  // Bulk CSV Handlers
  function downloadSampleCsv() {
    const sample = [
      'Name,SKU,Barcode,Category,PurchasePrice,SellingPrice,OpeningStock,MinStock,Unit',
      'Classmate A4 Notebook 200P,NB-CLM-200,890251900101,Notebooks & Record Books,42,60,50,10,pcs',
      'Cello Butterflow Blue Pen,PEN-CLL-BLU,890123400201,Pens & Pencils,7,10,100,20,pcs',
      'JK Copier A4 Paper 500 Sheets,PPR-JK-A4,890123400301,Paper Products,245,310,20,5,ream',
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'smartprint-stock-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleCsvFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const txt = String(ev.target?.result || '');
      setBulkText(txt);
      setBulkPreview(parseCsvText(txt));
    };
    reader.readAsText(file);
  }

  async function handleBulkImport() {
    if (bulkPreview.length === 0) return;
    setBulkLoading(true);
    setBulkResult(null);
    try {
      const res = await apiFetch('/products/bulk-import', {
        method: 'POST',
        body: JSON.stringify({ items: bulkPreview }),
      });
      setBulkResult(res);
      loadAll();
    } catch (err) {
      setBulkResult({ error: err.message });
    } finally {
      setBulkLoading(false);
    }
  }

  // Barcode Quick-Entry Handlers
  function handleBarcodeLookup(e) {
    e.preventDefault();
    const code = scanCode.trim();
    if (!code) return;
    const found = products.find(
      (p) =>
        (p.barcode && p.barcode.toLowerCase() === code.toLowerCase()) ||
        p.sku.toLowerCase() === code.toLowerCase()
    );
    if (found) {
      setScanMatched(found);
      setScanForm({
        name: found.name,
        category_id: found.category_id ? String(found.category_id) : '',
        purchase_price: paiseToRupees(found.purchase_price_paise),
        selling_price: paiseToRupees(found.selling_price_paise),
        qty: '1',
        unit: found.unit,
      });
    } else {
      setScanMatched(false);
      setScanForm({
        name: '',
        category_id: categories[0]?.id ? String(categories[0].id) : '',
        purchase_price: '',
        selling_price: '',
        qty: '1',
        unit: 'pcs',
      });
    }
  }

  async function handleQuickScanSave(e) {
    e.preventDefault();
    const qty = parseInt(scanForm.qty, 10) || 1;
    if (scanMatched) {
      await apiFetch('/inventory/adjustment', {
        method: 'POST',
        body: JSON.stringify({
          product_id: scanMatched.id,
          adjustment_type: 'adjustment_add',
          quantity: qty,
          note: 'Supermarket barcode quick stock-in',
        }),
      });
      setScanLog((prev) => [
        { name: scanMatched.name, code: scanCode, qty: `+${qty}`, mode: 'Added Stock' },
        ...prev.slice(0, 9),
      ]);
    } else {
      await apiFetch('/products', {
        method: 'POST',
        body: JSON.stringify({
          name: scanForm.name.trim(),
          sku: scanCode.trim(),
          barcode: scanCode.trim(),
          category_id: scanForm.category_id ? Number(scanForm.category_id) : null,
          purchase_price_paise: rupeesToPaise(scanForm.purchase_price),
          selling_price_paise: rupeesToPaise(scanForm.selling_price),
          current_stock: qty,
          minimum_stock: 5,
          unit: scanForm.unit.trim() || 'pcs',
        }),
      });
      setScanLog((prev) => [
        { name: scanForm.name.trim(), code: scanCode, qty: `${qty}`, mode: 'New Product' },
        ...prev.slice(0, 9),
      ]);
    }

    setScanCode('');
    setScanMatched(null);
    loadAll();
    setTimeout(() => scanInputRef.current?.focus(), 50);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Products & Bulk Stock Entry</h1>
          <p className="text-sm text-slate-500">
            Add products individually, scan barcodes like a supermarket, or bulk-import from Excel/CSV
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => {
                setScanOpen(true);
                setScanMatched(null);
                setScanCode('');
                setTimeout(() => scanInputRef.current?.focus(), 100);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl cursor-pointer"
            >
              <Barcode className="w-4 h-4" />
              Barcode Quick Entry
            </button>
            <button
              onClick={() => {
                setBulkOpen(true);
                setBulkResult(null);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Bulk CSV / Excel Import
            </button>
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Product
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name, SKU, or barcode..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Product</th>
              <th className="px-4 py-3 font-semibold">SKU / Barcode</th>
              <th className="px-4 py-3 font-semibold">Category</th>
              <th className="px-4 py-3 font-semibold text-right">Per Unit</th>
              <th className="px-4 py-3 font-semibold text-right">Total Price</th>
              <th className="px-4 py-3 font-semibold text-right">Selling</th>
              <th className="px-4 py-3 font-semibold text-right">Qty / Stock</th>
              {canEdit && <th className="px-4 py-3 font-semibold text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {products.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                  No products yet. Use <strong>Barcode Quick Entry</strong>, <strong>Bulk CSV / Excel Import</strong>, or <strong>Add Product</strong> to stock your shop.
                </td>
              </tr>
            ) : (
              products.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-900 flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500 shrink-0">
                      <Package className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-semibold">{p.name}</p>
                      {p.supplier_name && (
                        <p className="text-xs text-slate-400">{p.supplier_name}</p>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">
                    <div>{p.sku}</div>
                    {p.barcode && <div className="text-slate-400">{p.barcode}</div>}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{p.category_name || '—'}</td>
                  <td className="px-4 py-3 text-right text-slate-600">
                    {formatINR(p.purchase_price_paise)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-600">
                    {formatINR((p.purchase_price_paise || 0) * (p.current_stock || 0))}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-slate-900">
                    {formatINR(p.selling_price_paise)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${
                        p.current_stock <= p.minimum_stock
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {p.current_stock} {p.unit}
                    </span>
                  </td>
                  {canEdit && (
                    <td className="px-4 py-3 text-right space-x-1">
                      <button
                        onClick={() => openEdit(p)}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeactivate(p)}
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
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

      {/* Bulk CSV / Excel Import Modal */}
      {bulkOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900">Bulk CSV / Excel Stock Import</h3>
                <p className="text-xs text-slate-500">
                  Upload a CSV file or paste rows directly from Excel / Google Sheets
                </p>
              </div>
              <button onClick={() => setBulkOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div className="text-xs text-slate-600">
                  Columns: <span className="font-mono font-semibold">Name, SKU, Barcode, Category, PurchasePrice, SellingPrice, OpeningStock, MinStock, Unit</span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={downloadSampleCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Template
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Choose CSV File
                    <input type="file" accept=".csv,.txt" onChange={handleCsvFile} className="hidden" />
                  </label>
                </div>
              </div>

              <textarea
                rows={6}
                value={bulkText}
                onChange={(e) => {
                  setBulkText(e.target.value);
                  setBulkPreview(parseCsvText(e.target.value));
                }}
                placeholder="Paste Excel / CSV rows here...&#10;Example: Classmate A4 Notebook,NB-01,89012345,Notebooks,42,60,50,10,pcs"
                className="w-full p-3 border border-slate-300 rounded-xl text-xs font-mono"
              />

              {bulkResult && (
                <div className={`p-3 rounded-xl text-xs ${bulkResult.error ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-800'}`}>
                  {bulkResult.error
                    ? bulkResult.error
                    : `Import complete! Created ${bulkResult.created} new products, updated ${bulkResult.updated} existing products.`}
                </div>
              )}

              {bulkPreview.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-48">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2">Name</th>
                        <th className="px-3 py-2">SKU</th>
                        <th className="px-3 py-2">Barcode</th>
                        <th className="px-3 py-2">Category</th>
                        <th className="px-3 py-2 text-right">Buy</th>
                        <th className="px-3 py-2 text-right">Sell</th>
                        <th className="px-3 py-2 text-right">Stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {bulkPreview.slice(0, 50).map((r, i) => (
                        <tr key={i}>
                          <td className="px-3 py-1.5 font-medium">{r.name}</td>
                          <td className="px-3 py-1.5 font-mono">{r.sku || 'auto'}</td>
                          <td className="px-3 py-1.5 font-mono">{r.barcode}</td>
                          <td className="px-3 py-1.5">{r.category_name}</td>
                          <td className="px-3 py-1.5 text-right">{formatINR(r.purchase_price_paise)}</td>
                          <td className="px-3 py-1.5 text-right">{formatINR(r.selling_price_paise)}</td>
                          <td className="px-3 py-1.5 text-right">{r.current_stock} {r.unit}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex justify-between items-center">
              <span className="text-xs text-slate-500">{bulkPreview.length} rows ready</span>
              <div className="flex gap-2">
                <button
                  onClick={() => setBulkOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 cursor-pointer"
                >
                  Close
                </button>
                <button
                  onClick={handleBulkImport}
                  disabled={bulkPreview.length === 0 || bulkLoading}
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {bulkLoading ? 'Importing...' : `Import ${bulkPreview.length} Products`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Supermarket Barcode Quick Entry Modal */}
      {scanOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-indigo-600 text-white">
              <div>
                <h3 className="font-bold">Supermarket Barcode Quick Entry</h3>
                <p className="text-xs text-indigo-100">Scan barcode or type SKU and press Enter</p>
              </div>
              <button onClick={() => setScanOpen(false)} className="text-indigo-100 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <form onSubmit={handleBarcodeLookup} className="flex gap-2">
                <input
                  ref={scanInputRef}
                  type="text"
                  value={scanCode}
                  onChange={(e) => setScanCode(e.target.value)}
                  placeholder="Scan barcode or type SKU..."
                  className="flex-1 px-3.5 py-2.5 border-2 border-indigo-300 rounded-xl text-sm font-mono focus:outline-none focus:border-indigo-600"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Lookup
                </button>
              </form>

              {scanMatched !== null && (
                <form onSubmit={handleQuickScanSave} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="text-xs font-bold uppercase text-indigo-700">
                    {scanMatched ? `Existing Product: ${scanMatched.name} (Stock: ${scanMatched.current_stock})` : 'New Barcode — Create & Add Stock'}
                  </div>

                  {!scanMatched && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        required
                        placeholder="Product Name *"
                        value={scanForm.name}
                        onChange={(e) => setScanForm({ ...scanForm, name: e.target.value })}
                        className="col-span-2 px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                      />
                      <select
                        value={scanForm.category_id}
                        onChange={(e) => setScanForm({ ...scanForm, category_id: e.target.value })}
                        className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                      >
                        <option value="">Category</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                      <input
                        type="text"
                        placeholder="Unit (pcs/box)"
                        value={scanForm.unit}
                        onChange={(e) => setScanForm({ ...scanForm, unit: e.target.value })}
                        className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                      />
                      <input
                        type="number"
                        step="0.01"
                        required
                        placeholder="Purchase ₹ *"
                        value={scanForm.purchase_price}
                        onChange={(e) => setScanForm({ ...scanForm, purchase_price: e.target.value })}
                        className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                      />
                      <input
                        type="number"
                        step="0.01"
                        required
                        placeholder="Selling ₹ *"
                        value={scanForm.selling_price}
                        onChange={(e) => setScanForm({ ...scanForm, selling_price: e.target.value })}
                        className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                      />
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <label className="text-xs font-medium text-slate-700">Quantity to Add:</label>
                    <input
                      type="number"
                      min="1"
                      required
                      autoFocus
                      value={scanForm.qty}
                      onChange={(e) => setScanForm({ ...scanForm, qty: e.target.value })}
                      className="w-24 px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold bg-white"
                    />
                    <button
                      type="submit"
                      className="ml-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      Save & Next Scan
                    </button>
                  </div>
                </form>
              )}

              {scanLog.length > 0 && (
                <div className="border-t border-slate-100 pt-3">
                  <p className="text-[11px] font-semibold text-slate-500 mb-1.5">Recent Scans:</p>
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {scanLog.map((l, idx) => (
                      <div key={idx} className="flex justify-between text-xs text-slate-700">
                        <span>{l.name} ({l.code})</span>
                        <span className="font-semibold text-emerald-700">{l.mode}: {l.qty}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Single Product Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-slate-900">
                {editing ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              {error && (
                <div className="p-3 rounded-lg bg-rose-50 text-rose-700 text-xs">{error}</div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Product Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  placeholder="e.g. Classmate A4 Notebook 200 Pages"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">SKU *</label>
                  <input
                    type="text"
                    required
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Barcode</label>
                  <input
                    type="text"
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={form.category_id}
                    onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    <option value="">None</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Supplier</label>
                  <select
                    value={form.supplier_id}
                    onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    <option value="">None</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Quantity *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    disabled={Boolean(editing)}
                    value={form.current_stock}
                    onChange={(e) => handleQtyChange(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Per Unit Price (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.purchase_price}
                    onChange={(e) => handleUnitPriceChange(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Total Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.total_price}
                    onChange={(e) => handleTotalPriceChange(e.target.value)}
                    placeholder="Auto"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Selling Price (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.selling_price}
                    onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
                    placeholder="0.00"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Min Stock Alert</label>
                  <input
                    type="number"
                    min="0"
                    value={form.minimum_stock}
                    onChange={(e) => setForm({ ...form, minimum_stock: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
                  <input
                    type="text"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    placeholder="pcs / box / ream"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
                >
                  {editing ? 'Update Product' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
