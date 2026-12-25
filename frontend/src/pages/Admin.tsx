import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Filter,
  Grid3x3,
  Receipt,
  Search,
  ShoppingCart,
  UsersRound,
} from 'lucide-react';
import { isAdmin } from '../lib/auth';
import { useToast } from '../hooks/useToast';
import ToastContainer from '../components/ToastContainer';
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

  return (
    <div className="min-h-screen bg-slate-50">
      <ToastContainer toasts={toast.toasts} onRemove={toast.removeToast} />

      <aside className="fixed left-0 top-0 h-screen w-64 bg-white border-r border-slate-200 p-6">
        <div className="flex items-center gap-3 mb-8">
          <div className="bg-blue-600 text-white p-2 rounded-xl">
            <BarChart3 size={24} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">管理后台</h1>
            <p className="text-xs text-slate-500">UniMart</p>
          </div>
        </div>

        <nav className="space-y-2">
          {ADMIN_TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-colors ${
                activeTab === key ? 'bg-blue-50 text-blue-600' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon size={20} />
              <span className="font-medium">{label}</span>
            </button>
          ))}
        </nav>

        <button
          onClick={() => navigate('/')}
          className="absolute bottom-6 left-6 right-6 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-xl transition-colors"
        >
          返回前台
        </button>
      </aside>

      <main className="ml-64 p-8">
        {searchable && (
          <div className="mb-6 flex items-center gap-4">
            <div className="relative flex-1">
              <Search
                className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                size={20}
              />
              <input
                type="text"
                placeholder={getSearchPlaceholder(activeTab)}
                value={searchKeyword}
                onChange={(event) => setSearchKeyword(event.target.value)}
                className="w-full pl-12 pr-4 py-3 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div className="hidden md:flex items-center gap-2 px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-500">
              <Filter size={18} />
              按关键词筛选
            </div>
          </div>
        )}

        {activeTab === 'dashboard' && <AdminDashboardTab toast={toast} />}
        {activeTab === 'users' && <AdminUsersTab searchKeyword={searchKeyword} toast={toast} />}
        {activeTab === 'products' && (
          <AdminProductsTab searchKeyword={searchKeyword} toast={toast} />
        )}
        {activeTab === 'orders' && <AdminOrdersTab searchKeyword={searchKeyword} toast={toast} />}
        {activeTab === 'categories' && <AdminCategoriesTab toast={toast} />}
      </main>
    </div>
  );
};

export default Admin;
