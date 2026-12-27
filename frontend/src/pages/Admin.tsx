import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  BarChart3,
  Grid3x3,
  Receipt,
  Search,
  ShoppingCart,
  UsersRound,
  X,
} from 'lucide-react';
import { isAdmin } from '../lib/auth';
import { useToast } from '../hooks/useToast';
import ToastContainer from '../components/ToastContainer';
import BrandLogo from '../components/BrandLogo';
import { AdminDashboardTab } from '../components/admin/AdminDashboardTab';
import { AdminUsersTab } from '../components/admin/AdminUsersTab';
import { AdminProductsTab } from '../components/admin/AdminProductsTab';
import { AdminOrdersTab } from '../components/admin/AdminOrdersTab';
import { AdminCategoriesTab } from '../components/admin/AdminCategoriesTab';

type AdminTab = 'dashboard' | 'users' | 'products' | 'orders' | 'categories';
type SearchableTab = Extract<AdminTab, 'users' | 'products' | 'orders'>;

type TabItem = {
  key: AdminTab;
  label: string;
  icon: typeof BarChart3;
};

const ADMIN_TABS: TabItem[] = [
  { key: 'dashboard', label: '数据概览', icon: BarChart3 },
  { key: 'users', label: '用户管理', icon: UsersRound },
  { key: 'products', label: '商品管理', icon: ShoppingCart },
  { key: 'orders', label: '订单管理', icon: Receipt },
  { key: 'categories', label: '分类管理', icon: Grid3x3 },
];

const getSearchPlaceholder = (tab: SearchableTab): string => {
  switch (tab) {
    case 'users':
      return '搜索学号、手机号或角色';
    case 'products':
      return '搜索商品标题';
    case 'orders':
      return '搜索订单编号';
    default:
      return '搜索';
  }
};

const Admin: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const showError = toast.error;
  const hasAdminAccess = isAdmin();
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [searchKeyword, setSearchKeyword] = useState('');

  useEffect(() => {
    if (!hasAdminAccess) {
      showError('您没有管理员权限');
      navigate('/');
    }
  }, [hasAdminAccess, navigate, showError]);

  if (!hasAdminAccess) {
    return null;
  }

  const searchable = activeTab === 'users' || activeTab === 'products' || activeTab === 'orders';
  const activeTabLabel = ADMIN_TABS.find((t) => t.key === activeTab)?.label ?? '数据概览';

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-slate-900 flex flex-col lg:flex-row">
      <ToastContainer toasts={toast.toasts} onRemove={toast.removeToast} />

      {/* Clean Light Workspace Sidebar */}
      <aside className="lg:fixed lg:inset-y-0 lg:left-0 w-full lg:w-60 bg-white border-b lg:border-b-0 lg:border-r border-slate-200/90 flex flex-col z-20">
        <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200/80">
          <div className="flex items-center gap-2.5">
            <BrandLogo size={28} className="shrink-0" />
            <div className="flex items-baseline gap-1.5">
              <span className="text-sm font-bold tracking-tight text-slate-900">UniMart</span>
              <span className="text-slate-300">/</span>
              <h1 className="text-xs font-medium text-slate-500">管理后台</h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/')}
            className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
          >
            <ArrowLeft size={13} />
            前台
          </button>
        </div>

        <nav className="flex lg:flex-col gap-1 p-3 overflow-x-auto no-scrollbar flex-1">
          {ADMIN_TABS.map(({ key, label, icon: Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setActiveTab(key);
                  setSearchKeyword('');
                }}
                className={`relative flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-slate-100 text-slate-900 font-semibold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 font-medium'
                }`}
              >
                {active && (
                  <span className="hidden lg:block absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-accent-600" />
                )}
                <Icon
                  size={16}
                  className={active ? 'text-accent-600' : 'text-slate-400'}
                  strokeWidth={active ? 2.1 : 1.8}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:block p-3 border-t border-slate-200/80">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="w-full flex items-center gap-2 px-3 py-2 text-[13px] font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition-colors"
          >
            <ArrowLeft size={15} />
            返回前台
          </button>
        </div>
      </aside>

      {/* Right Workspace Area */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        {/* Crisp Sticky Top Bar */}
        <header className="sticky top-0 z-10 min-h-14 bg-white/90 backdrop-blur-sm border-b border-slate-200/80 px-4 sm:px-8 py-3 sm:py-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm min-w-0 shrink-0">
            <span className="text-slate-400 hidden sm:inline">控制台</span>
            <span className="text-slate-300 hidden sm:inline">/</span>
            <span className="font-semibold text-slate-900 whitespace-nowrap">{activeTabLabel}</span>
          </div>

          {searchable && (
            <div className="relative w-full sm:max-w-xs">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                size={14}
              />
              <input
                type="text"
                placeholder={getSearchPlaceholder(activeTab)}
                value={searchKeyword}
                onChange={(event) => setSearchKeyword(event.target.value)}
                className="w-full h-9 pl-8 pr-8 bg-slate-50 border border-slate-200 rounded-lg text-[13px] text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-accent-500 focus:ring-2 focus:ring-accent-500/15 transition-all"
              />
              {searchKeyword && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => setSearchKeyword('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          )}
        </header>

        {/* Main Content */}
        <main className="flex-1 p-5 sm:p-7 max-w-[1320px] w-full">
          {activeTab === 'dashboard' && <AdminDashboardTab toast={toast} />}
          {activeTab === 'users' && <AdminUsersTab searchKeyword={searchKeyword} toast={toast} />}
          {activeTab === 'products' && (
            <AdminProductsTab searchKeyword={searchKeyword} toast={toast} />
          )}
          {activeTab === 'orders' && <AdminOrdersTab searchKeyword={searchKeyword} toast={toast} />}
          {activeTab === 'categories' && <AdminCategoriesTab toast={toast} />}
        </main>
      </div>
    </div>
  );
};

export default Admin;
