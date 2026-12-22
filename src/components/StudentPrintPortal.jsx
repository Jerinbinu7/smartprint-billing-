import React, { useEffect, useMemo, useState } from 'react';
import {
  Printer,
  Upload,
  FileText,
  CheckCircle2,
  CreditCard,
  Search,
  Clock,
  Sparkles,
  ArrowLeft,
  Smartphone,
} from 'lucide-react';
import { formatINR } from '../lib/api.js';

const STATUS_BADGE = {
  queued: { label: 'Paid • Queued for Printing', color: 'bg-amber-100 text-amber-800 border-amber-200' },
  printing: { label: 'Currently Printing', color: 'bg-sky-100 text-sky-800 border-sky-200' },
  ready: { label: 'Ready for Pickup!', color: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  completed: { label: 'Picked Up / Completed', color: 'bg-slate-100 text-slate-700 border-slate-200' },
  cancelled: { label: 'Cancelled', color: 'bg-rose-100 text-rose-700 border-rose-200' },
};

function formatFileSize(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function StudentPrintPortal({ onBackToShop }) {
  const [tab, setTab] = useState('order'); // 'order' | 'track'
  const [shop, setShop] = useState({ shop_name: 'SmartPrint Stationery & Printing' });
  const [services, setServices] = useState([]);
  const [loadingConfig, setLoadingConfig] = useState(true);

  // Upload state
  const [uploading, setUploading] = useState(false);
  const [uploadedFile, setUploadedFile] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Print options
  const [printServiceId, setPrintServiceId] = useState('');
  const [pageCount, setPageCount] = useState(1);
  const [copies, setCopies] = useState(1);
  const [sides, setSides] = useState('single');
  const [bindingServiceId, setBindingServiceId] = useState('');

  // Student details
  const [studentName, setStudentName] = useState('');
  const [classroom, setClassroom] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [notes, setNotes] = useState('');

  // Payment & submission
  const [upiData, setUpiData] = useState({ qr_data_url: null, upi_id: '', upi_uri: '' });
  const [paymentRef, setPaymentRef] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState(null);

  // Tracking
  const [trackQuery, setTrackQuery] = useState('');
  const [trackedOrder, setTrackedOrder] = useState(null);
  const [trackError, setTrackError] = useState('');
  const [tracking, setTracking] = useState(false);

  useEffect(() => {
    fetch('/api/v1/public/print-config')
      .then((r) => r.json())
      .then((data) => {
        setShop(data.shop || {});
        const svcs = data.services || [];
        setServices(svcs);
        const defaultPrint = svcs.find((s) => s.name.toLowerCase().includes('b/w printing'))
          || svcs.find((s) => s.category === 'Printing' && s.default_price_paise > 0)
          || svcs.find((s) => s.default_price_paise > 0);
        if (defaultPrint) setPrintServiceId(String(defaultPrint.id));
      })
      .catch(() => setErrorMsg('Unable to load shop printing prices. Please try again.'))
      .finally(() => setLoadingConfig(false));
  }, []);

  const printServices = useMemo(
    () => services.filter((s) => ['Printing', 'Photocopy', 'Scanning'].includes(s.category) && s.default_price_paise > 0),
    [services]
  );

  const bindingServices = useMemo(
    () => services.filter((s) => ['Binding', 'Finishing'].includes(s.category) && s.default_price_paise > 0),
    [services]
  );

  const selectedPrintSvc = useMemo(
    () => printServices.find((s) => String(s.id) === String(printServiceId)) || null,
    [printServices, printServiceId]
  );

  const selectedBindingSvc = useMemo(
    () => bindingServices.find((s) => String(s.id) === String(bindingServiceId)) || null,
    [bindingServices, bindingServiceId]
  );

  const pricing = useMemo(() => {
    const pages = Math.max(1, parseInt(pageCount, 10) || 1);
    const numCopies = Math.max(1, parseInt(copies, 10) || 1);
    const isBwDouble =
      sides === 'double' &&
      selectedPrintSvc &&
      (selectedPrintSvc.default_price_paise === 200 || /b\/w|photocopy/i.test(selectedPrintSvc.name));
    const printRate = isBwDouble ? 300 : (selectedPrintSvc?.default_price_paise || 0);
    const sheets = isBwDouble ? Math.ceil(pages / 2) : pages;
    const printSubtotal = sheets * numCopies * printRate;
    const bindingRate = selectedBindingSvc?.default_price_paise || 0;
    const bindingSubtotal = bindingRate * numCopies;
    return {
      pages,
      sheets,
      isBwDouble,
      numCopies,
      printRate,
      printSubtotal,
      bindingRate,
      bindingSubtotal,
      totalPaise: printSubtotal + bindingSubtotal,
    };
  }, [pageCount, copies, sides, selectedPrintSvc, selectedBindingSvc]);

  // Refresh UPI QR whenever total changes and shop has UPI configured
  useEffect(() => {
    if (!shop?.shop_upi_id || pricing.totalPaise <= 0) {
      setUpiData({ qr_data_url: null, upi_id: '', upi_uri: '' });
      return;
    }
    fetch('/api/v1/public/upi-qr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount_paise: pricing.totalPaise,
        note: `Print ${studentName || 'Student'}`,
      }),
    })
      .then((r) => r.json())
      .then((data) => setUpiData(data))
      .catch(() => {});
  }, [shop?.shop_upi_id, pricing.totalPaise, studentName]);

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('document', file);
      const res = await fetch('/api/v1/public/upload-inspect', {
        method: 'POST',
        body: formData,
      });
      const text = await res.text();
      let data = {};
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(text || `Upload failed (${res.status})`);
      }
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setUploadedFile(data);
      setPageCount(data.detected_pages || 1);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setUploading(false);
    }
  }

  async function submitPaidOrder(refToUse) {
    setErrorMsg('');
    if (!uploadedFile) {
      setErrorMsg('Please upload your document first.');
      return;
    }
    if (!studentName.trim()) {
      setErrorMsg('Please enter your name.');
      return;
    }
    if (!selectedPrintSvc) {
      setErrorMsg('Please select a printing type.');
      return;
    }
    if (!refToUse.trim()) {
      setErrorMsg('Please enter your online payment transaction ID / UTR or use Instant Online Pay.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/public/print-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          student_name: studentName.trim(),
          classroom: classroom.trim(),
          roll_number: rollNumber.trim(),
          student_phone: studentPhone.trim(),
          stored_filename: uploadedFile.stored_filename,
          original_filename: uploadedFile.original_filename,
          mime_type: uploadedFile.mime_type,
          file_size_bytes: uploadedFile.file_size_bytes,
          page_count: pricing.pages,
          copies: pricing.numCopies,
          print_service_id: selectedPrintSvc.id,
          sides,
          binding_service_id: selectedBindingSvc ? selectedBindingSvc.id : null,
          payment_ref: refToUse.trim(),
          notes: notes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to place order');
      setConfirmedOrder(data.order);
      setTrackQuery(data.order.order_number);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetOrder() {
    setConfirmedOrder(null);
    setUploadedFile(null);
    setPageCount(1);
    setCopies(1);
    setSides('single');
    setBindingServiceId('');
    setPaymentRef('');
    setNotes('');
    setErrorMsg('');
  }

  async function handleTrackOrder(e) {
    e?.preventDefault();
    if (!trackQuery.trim()) return;
    setTracking(true);
    setTrackError('');
    setTrackedOrder(null);
    try {
      const res = await fetch(`/api/v1/public/print-orders/${encodeURIComponent(trackQuery.trim())}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Order not found');
      setTrackedOrder(data.order);
    } catch (err) {
      setTrackError(err.message);
    } finally {
      setTracking(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-sky-50/40 to-indigo-50/50">
      {/* Top Bar */}
      <header className="bg-slate-900 text-white shadow-sm">
        <div className="max-w-4xl mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center">
              <Printer className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h1 className="font-bold text-base sm:text-lg leading-tight">
                {shop.shop_name || 'SmartPrint'} — Classroom Print Portal
              </h1>
              <p className="text-xs text-slate-400">
                Upload document • Instant price • Pay online • Collect printout
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setTab('order')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                tab === 'order' ? 'bg-sky-500 text-white' : 'bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              New Print Order
            </button>
            <button
              onClick={() => setTab('track')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                tab === 'track' ? 'bg-sky-500 text-white' : 'bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              Track Order
            </button>
            {onBackToShop && (
              <button
                onClick={onBackToShop}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                title="Return to Shop POS"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Shop
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 sm:py-8">
        {tab === 'track' ? (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-5">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Track Your Print Order</h2>
              <p className="text-sm text-slate-500">Enter your order number (e.g. PO-20261222-0001) to check status</p>
            </div>

            <form onSubmit={handleTrackOrder} className="flex gap-2">
              <input
                type="text"
                value={trackQuery}
                onChange={(e) => setTrackQuery(e.target.value)}
                placeholder="Enter Order Number (e.g. PO-20261222-0001)"
                className="flex-1 px-4 py-2.5 border border-slate-300 rounded-xl text-sm"
              />
              <button
                type="submit"
                disabled={tracking}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                <Search className="w-4 h-4" />
                {tracking ? 'Checking...' : 'Check Status'}
              </button>
            </form>

            {trackError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                {trackError}
              </div>
            )}

            {trackedOrder && (
              <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs text-slate-500">Order Number</p>
                    <p className="text-lg font-bold text-slate-900">{trackedOrder.order_number}</p>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                      (STATUS_BADGE[trackedOrder.order_status] || STATUS_BADGE.queued).color
                    }`}
                  >
                    {(STATUS_BADGE[trackedOrder.order_status] || STATUS_BADGE.queued).label}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 block">Student</span>
                    <span className="font-semibold text-slate-900">{trackedOrder.student_name}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Document</span>
                    <span className="font-semibold text-slate-900 truncate block">{trackedOrder.original_filename}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Print Details</span>
                    <span className="font-semibold text-slate-900">
                      {trackedOrder.page_count}p × {trackedOrder.copies}c ({trackedOrder.print_service_name})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Amount Paid</span>
                    <span className="font-bold text-emerald-700">{formatINR(trackedOrder.total_paise)}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : confirmedOrder ? (
          <div className="bg-white rounded-2xl border border-emerald-200 shadow-sm p-6 sm:p-8 text-center space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-slate-900">Print Order Confirmed & Paid!</h2>
              <p className="text-sm text-slate-500 mt-1">
                Your document is in the shop print queue. Show your Order Number at the counter to collect.
              </p>
            </div>

            <div className="max-w-md mx-auto bg-slate-50 rounded-2xl border border-slate-200 p-4 text-left space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Order Number</span>
                <span className="font-bold text-slate-900">{confirmedOrder.order_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Student</span>
                <span className="font-medium text-slate-900">
                  {confirmedOrder.student_name}
                  {confirmedOrder.classroom ? ` (${confirmedOrder.classroom})` : ''}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Document</span>
                <span className="font-medium text-slate-900 truncate max-w-[200px]">
                  {confirmedOrder.original_filename}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Print Job</span>
                <span className="font-medium text-slate-900">
                  {confirmedOrder.print_service_name} • {confirmedOrder.page_count}p × {confirmedOrder.copies}c
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200">
                <span className="font-semibold text-slate-700">Paid Online</span>
                <span className="font-bold text-emerald-600">{formatINR(confirmedOrder.total_paise)}</span>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-3">
              <button
                onClick={() => {
                  setTab('track');
                  setTrackedOrder(confirmedOrder);
                }}
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold cursor-pointer"
              >
                Track Order Status
              </button>
              <button
                onClick={handleResetOrder}
                className="px-5 py-2.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-sm font-semibold cursor-pointer"
              >
                Upload Another Document
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left 2 Columns: Upload + Options + Student Info */}
            <div className="lg:col-span-2 space-y-5">
              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                  {errorMsg}
                </div>
              )}

              {/* 1. Upload Document */}
              <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-slate-900 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-sky-100 text-sky-700 text-xs font-bold flex items-center justify-center">
                      1
                    </span>
                    Upload Document
                  </h2>
                  <span className="text-xs text-slate-400">PDF, Word, PPT, Image (max 25MB)</span>
                </div>

                <label className="block border-2 border-dashed border-slate-300 hover:border-sky-400 rounded-2xl p-6 text-center cursor-pointer transition bg-slate-50/50">
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.png,.jpg,.jpeg,.webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  {uploading ? (
                    <p className="text-sm font-medium text-sky-600">Uploading & inspecting document...</p>
                  ) : uploadedFile ? (
                    <div className="flex items-center justify-center gap-3 text-left">
                      <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{uploadedFile.original_filename}</p>
                        <p className="text-xs text-slate-500">
                          {formatFileSize(uploadedFile.file_size_bytes)} • Detected {uploadedFile.detected_pages} page(s) • Click to replace
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Upload className="w-8 h-8 text-slate-400 mx-auto" />
                      <p className="text-sm font-semibold text-slate-700">Click to choose your file</p>
                      <p className="text-xs text-slate-400">PDF page count is detected automatically</p>
                    </div>
                  )}
                </label>
              </section>

              {/* 2. Print Options */}
              <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs">
                <h2 className="font-bold text-slate-900 flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-sky-100 text-sky-700 text-xs font-bold flex items-center justify-center">
                    2
                  </span>
                  Print Settings & Price
                </h2>

                {loadingConfig ? (
                  <p className="text-sm text-slate-400">Loading shop print rates...</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">Print Type</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {printServices.map((svc) => {
                          const active = String(svc.id) === String(printServiceId);
                          return (
                            <button
                              type="button"
                              key={svc.id}
                              onClick={() => setPrintServiceId(String(svc.id))}
                              className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-center justify-between ${
                                active
                                  ? 'border-sky-500 bg-sky-50 ring-1 ring-sky-500'
                                  : 'border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <div>
                                <p className="text-sm font-semibold text-slate-900">{svc.name}</p>
                                <p className="text-[11px] text-slate-500">{svc.category}</p>
                              </div>
                              <span className="text-sm font-bold text-sky-700">
                                {formatINR(svc.default_price_paise)}/pg
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Number of Pages</label>
                      <input
                        type="number"
                        min="1"
                        value={pageCount}
                        onChange={(e) => setPageCount(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Copies</label>
                      <input
                        type="number"
                        min="1"
                        value={copies}
                        onChange={(e) => setCopies(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Print Sides</label>
                      <select
                        value={sides}
                        onChange={(e) => setSides(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                      >
                        <option value="single">Single-Sided (1 side per sheet)</option>
                        <option value="double">Double-Sided (Front & Back — ₹3/sheet B/W)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Binding / Finishing (Optional)
                      </label>
                      <select
                        value={bindingServiceId}
                        onChange={(e) => setBindingServiceId(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                      >
                        <option value="">None (Loose Sheets)</option>
                        {bindingServices.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} (+{formatINR(b.default_price_paise)}/copy)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </section>

              {/* 3. Student Details */}
              <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs">
                <h2 className="font-bold text-slate-900 flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-sky-100 text-sky-700 text-xs font-bold flex items-center justify-center">
                    3
                  </span>
                  Student & Classroom Details
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Student Name *</label>
                    <input
                      type="text"
                      required
                      value={studentName}
                      onChange={(e) => setStudentName(e.target.value)}
                      placeholder="e.g. Aarav Sharma"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Class / Section / Room</label>
                    <input
                      type="text"
                      value={classroom}
                      onChange={(e) => setClassroom(e.target.value)}
                      placeholder="e.g. CSE-B / Room 204"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Roll Number</label>
                    <input
                      type="text"
                      value={rollNumber}
                      onChange={(e) => setRollNumber(e.target.value)}
                      placeholder="e.g. 21CS045"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Phone / WhatsApp</label>
                    <input
                      type="tel"
                      value={studentPhone}
                      onChange={(e) => setStudentPhone(e.target.value)}
                      placeholder="10-digit mobile"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Special Instructions (Optional)
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g. Print pages 1-10 only, staple top left"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                    />
                  </div>
                </div>
              </section>
            </div>

            {/* Right Column: Price Summary & Online Payment */}
            <div className="space-y-5">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs sticky top-6">
                <h2 className="font-bold text-slate-900 flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-sky-600" />
                  Order Summary & Online Pay
                </h2>

                <div className="space-y-2 text-sm border-b border-slate-100 pb-3">
                  <div className="flex justify-between text-slate-600">
                    <span>
                      {selectedPrintSvc?.name || 'Printing'} (
                      {pricing.isBwDouble
                        ? `${pricing.sheets} sheets × ${pricing.numCopies}c @ ₹3`
                        : `${pricing.pages}p × ${pricing.numCopies}c`}
                      )
                    </span>
                    <span className="font-medium text-slate-900">{formatINR(pricing.printSubtotal)}</span>
                  </div>
                  {selectedBindingSvc && (
                    <div className="flex justify-between text-slate-600">
                      <span>
                        {selectedBindingSvc.name} (×{pricing.numCopies})
                      </span>
                      <span className="font-medium text-slate-900">{formatINR(pricing.bindingSubtotal)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-100">
                    <span>Total Payable</span>
                    <span className="text-sky-700 text-lg">{formatINR(pricing.totalPaise)}</span>
                  </div>
                </div>

                {/* UPI QR Section if configured */}
                {upiData.qr_data_url && (
                  <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-center space-y-2">
                    <p className="text-xs font-semibold text-sky-900 flex items-center justify-center gap-1">
                      <Smartphone className="w-3.5 h-3.5" /> Scan & Pay via UPI
                    </p>
                    <img
                      src={upiData.qr_data_url}
                      alt="UPI Payment QR"
                      className="w-40 h-40 mx-auto rounded-lg bg-white p-1.5 border border-sky-100"
                    />
                    <p className="text-[11px] text-sky-800 font-mono">{upiData.upi_id}</p>
                    <a
                      href={upiData.upi_uri}
                      className="inline-block text-xs font-semibold text-sky-700 underline"
                    >
                      Open in UPI App
                    </a>
                  </div>
                )}

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      UPI Transaction ID / Payment Ref
                    </label>
                    <input
                      type="text"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder="Enter 12-digit UTR / Ref after paying"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={submitting || !uploadedFile || pricing.totalPaise <= 0}
                    onClick={() => submitPaidOrder(paymentRef)}
                    className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50 transition"
                  >
                    {submitting ? 'Submitting Order...' : `Confirm Payment (${formatINR(pricing.totalPaise)})`}
                  </button>

                  <div className="relative flex py-1 items-center">
                    <div className="flex-grow border-t border-slate-200" />
                    <span className="shrink mx-2 text-[11px] text-slate-400 uppercase">or</span>
                    <div className="flex-grow border-t border-slate-200" />
                  </div>

                  <button
                    type="button"
                    disabled={submitting || !uploadedFile || pricing.totalPaise <= 0}
                    onClick={() => submitPaidOrder(`ONLINE-${Date.now().toString().slice(-6)}`)}
                    className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50 transition flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-4 h-4" />
                    Instant Online Pay ({formatINR(pricing.totalPaise)})
                  </button>
                  <p className="text-[11px] text-slate-400 text-center flex items-center justify-center gap-1">
                    <Clock className="w-3 h-3" /> Order goes straight to shop print queue
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
