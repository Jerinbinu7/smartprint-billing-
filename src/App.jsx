import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  Boxes,
  Receipt,
  Wallet,
  BarChart3,
  Settings,
  Printer,
  FileUp,
  GraduationCap,
  Menu,
  X,
} from 'lucide-react';
import { apiFetch } from './lib/api.js';
import DashboardPage from './components/DashboardPage.jsx';
import PosPage from './components/PosPage.jsx';
import ProductsPage from './components/ProductsPage.jsx';
import InventoryPage from './components/InventoryPage.jsx';
import InvoicesPage from './components/InvoicesPage.jsx';
import ExpensesReportsPage from './components/ExpensesReportsPage.jsx';
import SettingsPage from './components/SettingsPage.jsx';
import ServicesPriceListPage from './components/ServicesPriceListPage.jsx';
import PrintOrdersPage from './components/PrintOrdersPage.jsx';
import StudentPrintPortal from './components/StudentPrintPortal.jsx';
import ReceiptModal from './components/ReceiptModal.jsx';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'pos', label: 'POS & Quick Bill', icon: ShoppingBag },
  { id: 'print_orders', label: 'Print Orders', icon: FileUp },
  { id: 'services', label: 'Printing & Prices', icon: Printer },
  { id: 'products', label: 'Products & Bulk Add', icon: Package },
  { id: 'inventory', label: 'Inventory & Stock', icon: Boxes },
  { id: 'invoices', label: 'Invoices & Bills', icon: Receipt },
  { id: 'expenses', label: 'Expenses', icon: Wallet },
  { id: 'reports', label: 'Profit & Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [user] = useState({
    id: 1,
    name: 'Shop Owner',
    email: 'owner@smartprint.local',
    role: 'owner',
  });
  const [activeTab, setActiveTab] = useState('pos');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settings, setSettings] = useState({});
  const [receiptData, setReceiptData] = useState(null);
  const [queuedCount, setQueuedCount] = useState(0);
  const [isStudentPortal, setIsStudentPortal] = useState(() => {
    const path = window.location.pathname.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    return path === '/student' || path === '/print' || params.get('portal') === 'student';
  });

  useEffect(() => {
    if (isStudentPortal) return;
    apiFetch('/settings')
      .then((res) => setSettings(res.settings || {}))
      .catch(() => {});

    const fetchCounts = () => {
      apiFetch('/print-orders?limit=1')
        .then((res) => setQueuedCount((res.counts?.queued || 0) + (res.counts?.printing || 0)))
        .catch(() => {});
    };
    fetchCounts();
    const timer = setInterval(fetchCounts, 20000);
    return () => clearInterval(timer);
  }, [isStudentPortal]);

  function openStudentPortal() {
    window.history.pushState({}, '', '/student');
    setIsStudentPortal(true);
  }

  function backToShop() {
    window.history.pushState({}, '', '/');
    setIsStudentPortal(false);
  }

  if (isStudentPortal) {
    return <StudentPrintPortal onBackToShop={backToShop} />;
  }

  async function openReceiptById(saleId) {
    const res = await apiFetch(`/sales/${saleId}`);
    setReceiptData({ sale: res.sale, items: res.items });
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-slate-900 text-slate-200 flex flex-col transition-transform md:static md:translate-x-0 no-print ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center">
              <Printer className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <span className="font-bold text-white tracking-tight block leading-tight">SmartPrint</span>
              <span className="text-[11px] text-slate-400">POS & Shop Manager</span>
            </div>
          </div>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="md:hidden text-slate-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                  active
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="flex-1 text-left">{item.label}</span>
                {item.id === 'print_orders' && queuedCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-amber-500 text-slate-950">
                    {queuedCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-2.5">
          <button
            onClick={openStudentPortal}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs font-semibold cursor-pointer transition"
          >
            <GraduationCap className="w-4 h-4" />
            Student Print Portal
          </button>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">{user.name}</p>
            <p className="text-[11px] text-slate-400 uppercase">{user.role}</p>
          </div>
        </div>
      </aside>

      {/* Mobile Header */}
      <header className="md:hidden bg-slate-900 text-white px-4 py-3 flex items-center justify-between no-print">
        <div className="flex items-center gap-2">
          <Printer className="w-5 h-5 text-sky-400" />
          <span className="font-bold">SmartPrint</span>
        </div>
        <button onClick={() => setMobileMenuOpen(true)} className="p-1.5 rounded-lg bg-slate-800">
          <Menu className="w-5 h-5" />
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
        {activeTab === 'dashboard' && (
          <DashboardPage onNavigate={setActiveTab} onViewReceipt={openReceiptById} />
        )}
        {activeTab === 'pos' && (
          <PosPage onSaleCompleted={(sale, items) => setReceiptData({ sale, items })} />
        )}
        {activeTab === 'print_orders' && (
          <PrintOrdersPage
            onViewReceipt={openReceiptById}
            onOpenStudentPortal={openStudentPortal}
            onCountsChange={(c) => setQueuedCount((c?.queued || 0) + (c?.printing || 0))}
          />
        )}
        {activeTab === 'services' && <ServicesPriceListPage />}
        {activeTab === 'products' && <ProductsPage user={user} />}
        {activeTab === 'inventory' && <InventoryPage user={user} />}
        {activeTab === 'invoices' && (
          <InvoicesPage user={user} onViewReceipt={openReceiptById} />
        )}
        {(activeTab === 'expenses' || activeTab === 'reports') && (
          <ExpensesReportsPage user={user} initialTab={activeTab} />
        )}
        {activeTab === 'settings' && (
          <SettingsPage user={user} onSettingsUpdated={setSettings} />
        )}
      </main>

      {/* Printable Receipt Modal */}
      {receiptData && (
        <ReceiptModal
          sale={receiptData.sale}
          items={receiptData.items}
          settings={settings}
          onClose={() => setReceiptData(null)}
        />
      )}
    </div>
  );
}
