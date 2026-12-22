import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Zap,
  Package,
  Printer,
  ShoppingCart,
  User,
  Phone,
  CheckCircle2,
} from 'lucide-react';
import { apiFetch, formatINR, paiseToRupees, rupeesToPaise } from '../lib/api.js';

const PAYMENT_METHODS = [
  { id: 'cash', label: 'Cash' },
  { id: 'upi', label: 'UPI' },
  { id: 'card', label: 'Card' },
  { id: 'online', label: 'Online' },
  { id: 'pending', label: 'Pending' },
];

export default function PosPage({ onSaleCompleted }) {
  const [mode, setMode] = useState('products'); // 'products' | 'services'
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState('all');

  // Quick service inline entry
  const [activeService, setActiveService] = useState(null);
  const [svcAmount, setSvcAmount] = useState('');
  const [svcQty, setSvcQty] = useState('1');
  const [svcCustomName, setSvcCustomName] = useState('');

  // Cart & checkout
  const [cart, setCart] = useState([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discountRupees, setDiscountRupees] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function loadPosData() {
    try {
      const [prodRes, catRes, svcRes] = await Promise.all([
        apiFetch('/products?active_only=1'),
        apiFetch('/categories'),
        apiFetch('/services?active_only=1'),
      ]);
      setProducts(prodRes.products || []);
      setCategories(catRes.categories || []);
      setServices(svcRes.services || []);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadPosData();
  }, []);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCat = selectedCat === 'all' || String(p.category_id) === String(selectedCat);
      if (!matchesCat) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    });
  }, [products, search, selectedCat]);

  function addProductToCart(product) {
    setError('');
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.item_type === 'product' && i.product_id === product.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [
        ...prev,
        {
          key: `p-${product.id}`,
          item_type: 'product',
          product_id: product.id,
          service_id: null,
          item_name: product.name,
          quantity: 1,
          unit_price_paise: product.selling_price_paise,
          max_stock: product.current_stock,
        },
      ];
    });
  }

  function handleSearchKeyDown(e) {
    if (e.key === 'Enter' && search.trim()) {
      const q = search.trim().toLowerCase();
      const exact = products.find(
        (p) => p.barcode?.toLowerCase() === q || p.sku.toLowerCase() === q
      );
      if (exact) {
        addProductToCart(exact);
        setSearch('');
      } else if (filteredProducts.length === 1) {
        addProductToCart(filteredProducts[0]);
        setSearch('');
      }
    }
  }

  function openQuickService(svc) {
    setActiveService(svc);
    setSvcAmount(svc.default_price_paise > 0 ? paiseToRupees(svc.default_price_paise) : '');
    setSvcQty('1');
    setSvcCustomName(svc.name);
  }

  function addQuickServiceToCart(e) {
    e.preventDefault();
    if (!activeService) return;
    const unitPaise = rupeesToPaise(svcAmount);
    const qty = Math.max(1, parseInt(svcQty, 10) || 1);
    const name = (svcCustomName || activeService.name).trim();
    if (unitPaise <= 0) {
      setError('Please enter a valid service amount');
      return;
    }
    setError('');
    setCart((prev) => [
      ...prev,
      {
        key: `s-${activeService.id}-${Date.now()}`,
        item_type: 'service',
        product_id: null,
        service_id: activeService.id,
        item_name: name,
        quantity: qty,
        unit_price_paise: unitPaise,
      },
    ]);
    setActiveService(null);
    setSvcAmount('');
    setSvcQty('1');
  }

  function updateQty(key, delta) {
    setCart((prev) =>
      prev
        .map((item) => (item.key === key ? { ...item, quantity: item.quantity + delta } : item))
        .filter((item) => item.quantity > 0)
    );
  }

  function removeItem(key) {
    setCart((prev) => prev.filter((item) => item.key !== key));
  }

  const subtotalPaise = cart.reduce((sum, i) => sum + i.quantity * i.unit_price_paise, 0);
  const discountPaise = Math.min(subtotalPaise, rupeesToPaise(discountRupees));
  const totalPaise = Math.max(0, subtotalPaise - discountPaise);

  async function handleCheckout() {
    if (cart.length === 0) return;
    setSubmitting(true);
    setError('');
    try {
      const payload = {
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        discount_paise: discountPaise,
        payment_method: paymentMethod,
        items: cart.map((c) => ({
          item_type: c.item_type,
          product_id: c.product_id,
          service_id: c.service_id,
          item_name: c.item_name,
          quantity: c.quantity,
          unit_price_paise: c.unit_price_paise,
          discount_paise: 0,
        })),
      };
      const res = await apiFetch('/sales', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setDiscountRupees('');
      setPaymentMethod('cash');
      await loadPosData();
      onSaleCompleted(res.sale, res.items);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Catalog & Quick Services */}
      <div className="lg:col-span-7 xl:col-span-8 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex gap-2">
            <button
              onClick={() => setMode('products')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
                mode === 'products'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Package className="w-4 h-4" />
              Stationery Products
            </button>
            <button
              onClick={() => setMode('services')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
                mode === 'services'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
              }`}
            >
              <Zap className="w-4 h-4" />
              Quick Service Billing
            </button>
          </div>

          {mode === 'products' && (
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search name, SKU, or scan barcode..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          )}
        </div>

        {mode === 'products' ? (
          <>
            {/* Category Pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              <button
                onClick={() => setSelectedCat('all')}
                className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer ${
                  selectedCat === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                All Categories
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCat(String(cat.id))}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer ${
                    String(selectedCat) === String(cat.id)
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            {/* Product Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredProducts.map((p) => (
                <button
                  key={p.id}
                  onClick={() => addProductToCart(p)}
                  className="text-left bg-white p-3.5 rounded-2xl border border-slate-200 hover:border-sky-400 hover:shadow-sm transition flex flex-col justify-between cursor-pointer"
                >
                  <div>
                    <div className="flex items-start justify-between gap-1">
                      <span className="text-[10px] font-mono text-slate-400">{p.sku}</span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${
                          p.current_stock <= 0
                            ? 'bg-rose-50 text-rose-700'
                            : p.current_stock <= p.minimum_stock
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {p.current_stock} {p.unit}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 mt-1.5 line-clamp-2">
                      {p.name}
                    </h3>
                  </div>
                  <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900">
                      {formatINR(p.selling_price_paise)}
                    </span>
                    <span className="w-6 h-6 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center">
                      <Plus className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="space-y-4">
            {/* Quick Service Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {services.map((svc) => (
                <button
                  key={svc.id}
                  onClick={() => openQuickService(svc)}
                  className={`text-left p-4 rounded-2xl border transition cursor-pointer ${
                    activeService?.id === svc.id
                      ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-200'
                      : 'bg-white border-slate-200 hover:border-indigo-400'
                  }`}
                >
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600">
                    {svc.category}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900 mt-1">{svc.name}</h3>
                  <p className="text-xs text-slate-500 mt-2">
                    {svc.default_price_paise > 0
                      ? `Default: ${formatINR(svc.default_price_paise)}`
                      : 'Manual amount'}
                  </p>
                </button>
              ))}
            </div>

            {/* Inline Quick Service Amount Form */}
            {activeService && (
              <form
                onSubmit={addQuickServiceToCart}
                className="bg-white p-5 rounded-2xl border-2 border-indigo-500 shadow-sm space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-slate-900">
                    Add Quick Service: {activeService.name}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveService(null)}
                    className="text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Service Description</label>
                    <input
                      type="text"
                      value={svcCustomName}
                      onChange={(e) => setSvcCustomName(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Amount / Rate (₹)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      autoFocus
                      value={svcAmount}
                      onChange={(e) => setSvcAmount(e.target.value)}
                      placeholder="e.g. 150"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-semibold"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Quantity</label>
                    <input
                      type="number"
                      min="1"
                      value={svcQty}
                      onChange={(e) => setSvcQty(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                      required
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add to Bill
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Right: Current Bill / Cart */}
      <div className="lg:col-span-5 xl:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden sticky top-4">
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingCart className="w-4 h-4 text-sky-400" />
            <h2 className="font-semibold text-sm">Current Bill</h2>
          </div>
          {cart.length > 0 && (
            <button
              onClick={() => setCart([])}
              className="text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        <div className="p-4 space-y-4">
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              {error}
            </div>
          )}

          {/* Optional Customer Info */}
          <div className="grid grid-cols-2 gap-2">
            <div className="relative">
              <User className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Customer (optional)"
                className="w-full pl-8 pr-2 py-1.5 border border-slate-200 rounded-lg text-xs"
              />
            </div>
            <div className="relative">
              <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="Mobile (optional)"
                className="w-full pl-8 pr-2 py-1.5 border border-slate-200 rounded-lg text-xs"
              />
            </div>
          </div>

          {/* Cart Items */}
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
            {cart.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                Click any product or quick service to add to bill
              </div>
            ) : (
              cart.map((item) => (
                <div key={item.key} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900 truncate">{item.item_name}</p>
                    <p className="text-[11px] text-slate-500">
                      {formatINR(item.unit_price_paise)} × {item.quantity}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => updateQty(item.key, -1)}
                      className="w-6 h-6 rounded-md bg-slate-100 hover:bg-slate-200 flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-6 text-center text-xs font-semibold">{item.quantity}</span>
                    <button
                      onClick={() => updateQty(item.key, 1)}
                      className="w-6 h-6 rounded-md bg-slate-100 hover:bg-slate-200 flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="w-16 text-right text-xs font-bold text-slate-900">
                    {formatINR(item.quantity * item.unit_price_paise)}
                  </div>

                  <button
                    onClick={() => removeItem(item.key)}
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Totals & Discount */}
          <div className="border-t border-slate-200 pt-3 space-y-2 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-medium">{formatINR(subtotalPaise)}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600">
              <span>Discount (₹)</span>
              <input
                type="number"
                min="0"
                value={discountRupees}
                onChange={(e) => setDiscountRupees(e.target.value)}
                placeholder="0"
                className="w-20 px-2 py-1 border border-slate-200 rounded-md text-right text-xs"
              />
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900 pt-1 border-t border-slate-100">
              <span>Total</span>
              <span>{formatINR(totalPaise)}</span>
            </div>
          </div>

          {/* Payment Method */}
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">Payment Method</label>
            <div className="grid grid-cols-5 gap-1.5">
              {PAYMENT_METHODS.map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPaymentMethod(pm.id)}
                  className={`py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                    paymentMethod === pm.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {pm.label}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={handleCheckout}
            disabled={cart.length === 0 || submitting}
            className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-semibold rounded-xl text-sm flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            {submitting ? 'Saving Bill...' : `Complete & Print Bill (${formatINR(totalPaise)})`}
          </button>
        </div>
      </div>
    </div>
  );
}
