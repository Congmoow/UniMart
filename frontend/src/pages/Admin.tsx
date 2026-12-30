import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  BarChart3,
  Grid2X2,
  ReceiptText,
  Search,
  ShoppingBag,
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
import '../components/admin/admin.css';

const tabs = [
  { key: 'dashboard', label: '数据概览', icon: BarChart3, search: '' },
  { key: 'users', label: '用户管理', icon: UsersRound, search: '搜索学号或手机号' },
  { key: 'products', label: '商品管理', icon: ShoppingBag, search: '搜索商品标题或描述' },
  { key: 'orders', label: '订单管理', icon: ReceiptText, search: '按订单编号查订单和反馈' },
  { key: 'categories', label: '分类管理', icon: Grid2X2, search: '' },
] as const;

export default function Admin() {
  const navigate = useNavigate();
  const toast = useToast();
  const showError = toast.error;
  const authorized = isAdmin();
  const [current, setCurrent] = useState<(typeof tabs)[number]>(tabs[0]);
  const [input, setInput] = useState('');
  const [keyword, setKeyword] = useState('');
  useEffect(() => {
    if (!authorized) {
      showError('您没有管理员权限');
      navigate('/');
    }
  }, [authorized, navigate, showError]);
  useEffect(() => {
    const id = window.setTimeout(() => setKeyword(input.trim()), 280);
    return () => window.clearTimeout(id);
  }, [input]);
  if (!authorized) return null;
  function clear() {
    setInput('');
    setKeyword('');
  }
  return (
    <div className="admin-app">
      <ToastContainer toasts={toast.toasts} onRemove={toast.removeToast} />
      <aside>
        <div className="admin-brand">
          <BrandLogo size={35} />
          <div>
            <strong>UniMart</strong>
            <h1>管理后台</h1>
          </div>
        </div>
        <nav aria-label="后台导航">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              aria-current={current === tab ? 'page' : undefined}
              onClick={() => {
                if (current === tab) return;
                clear();
                setCurrent(tab);
                window.scrollTo?.(0, 0);
              }}
            >
              <tab.icon aria-hidden size={19} />
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>
        <button className="admin-back" onClick={() => navigate('/')}>
          <ArrowLeft aria-hidden size={17} />
          返回前台
        </button>
      </aside>
      <main>
        <header className="admin-header">
          <h2 className="um-title">{current.label}</h2>
          {current.search && (
            <form
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                setKeyword(input.trim());
              }}
            >
              <Search size={18} aria-hidden />
              <input
                placeholder={current.search}
                aria-label={current.search}
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
              {input && (
                <button type="button" aria-label="清空搜索" onClick={clear}>
                  <X size={16} />
                </button>
              )}
            </form>
          )}
        </header>
        <div key={current.key + ':' + keyword} className="admin-panels">
          {current.key === 'dashboard' && <AdminDashboardTab />}
          {current.key === 'users' && <AdminUsersTab searchKeyword={keyword} toast={toast} />}
          {current.key === 'products' && <AdminProductsTab searchKeyword={keyword} toast={toast} />}
          {current.key === 'orders' && <AdminOrdersTab searchKeyword={keyword} />}
          {current.key === 'categories' && <AdminCategoriesTab toast={toast} />}
        </div>
      </main>
    </div>
  );
}
