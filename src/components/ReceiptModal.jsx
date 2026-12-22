import React from 'react';
import { X, Printer } from 'lucide-react';
import { formatINR } from '../lib/api.js';

export default function ReceiptModal({ sale, items, settings, onClose }) {
  if (!sale) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between no-print">
          <h3 className="font-semibold text-slate-800">Invoice Receipt</h3>
          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto font-mono text-xs text-slate-900 bg-white">
          <div className="text-center border-b border-dashed border-slate-300 pb-3 mb-3">
            <h2 className="text-base font-bold uppercase tracking-wide">
              {settings?.shop_name || 'SmartPrint Stationery & Printing'}
            </h2>
            {settings?.shop_address && <p className="text-[11px] text-slate-600">{settings.shop_address}</p>}
            {settings?.shop_phone && <p className="text-[11px] text-slate-600">Tel: {settings.shop_phone}</p>}
            {settings?.shop_gstin && <p className="text-[11px] text-slate-600">GSTIN: {settings.shop_gstin}</p>}
          </div>

          <div className="space-y-1 border-b border-dashed border-slate-300 pb-3 mb-3">
            <div className="flex justify-between">
              <span className="text-slate-500">Invoice:</span>
              <span className="font-bold">{sale.invoice_number}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Date:</span>
              <span>{sale.created_at}</span>
            </div>
            {sale.customer_name && (
              <div className="flex justify-between">
                <span className="text-slate-500">Customer:</span>
                <span>{sale.customer_name} {sale.customer_phone ? `(${sale.customer_phone})` : ''}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-500">Payment:</span>
              <span className="uppercase font-semibold">
                {sale.payment_method} ({sale.payment_status})
              </span>
            </div>
          </div>

          <table className="w-full mb-3">
            <thead>
              <tr className="border-b border-slate-300 text-left text-slate-500">
                <th className="py-1 font-medium">Item</th>
                <th className="py-1 text-right font-medium">Qty</th>
                <th className="py-1 text-right font-medium">Rate</th>
                <th className="py-1 text-right font-medium">Amt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dashed divide-slate-200">
              {(items || []).map((item, idx) => (
                <tr key={idx}>
                  <td className="py-1.5 pr-2">{item.item_name}</td>
                  <td className="py-1.5 text-right">{item.quantity}</td>
                  <td className="py-1.5 text-right">{formatINR(item.unit_price_paise)}</td>
                  <td className="py-1.5 text-right font-semibold">{formatINR(item.total_paise)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="border-t border-dashed border-slate-300 pt-2.5 space-y-1">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatINR(sale.subtotal_paise)}</span>
            </div>
            {sale.discount_paise > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span>-{formatINR(sale.discount_paise)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold border-t border-slate-300 pt-1.5 mt-1.5">
              <span>TOTAL</span>
              <span>{formatINR(sale.total_paise)}</span>
            </div>
          </div>

          <div className="text-center border-t border-dashed border-slate-300 mt-4 pt-3 text-[11px] text-slate-500">
            <p>{settings?.receipt_footer || 'Thank you for visiting SmartPrint!'}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
