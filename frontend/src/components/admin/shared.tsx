import React from 'react';
import { motion } from 'framer-motion';
import type { AdminCategoryListItem, OrderStatus, ProductStatus } from '@unimart/shared';
import type { useToast } from '../../hooks/useToast';

export type AdminToast = ReturnType<typeof useToast>;
export type ColorTone = 'blue' | 'green' | 'purple' | 'orange';

export type CategoryChartItem = {
  name: string;
  value: number;
  color: string;
};

export const CATEGORY_COLORS = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#f43f5e',
];

export const CATEGORY_ICONS: Record<string, string> = {
  数码产品: '💻',
  书籍教材: '📚',
  图书教材: '📚',
  生活用品: '🪥',
  运动器材: '🏸',
  衣物鞋帽: '👟',
  服装配饰: '👕',
  美妆护肤: '🧴',
  食品饮料: '🍱',
  文具办公: '🖊️',
  家具家电: '🪑',
  其他: '📦',
};

export const CARD_COLORS: Record<ColorTone, { bg: string; light: string; badge: string }> = {
  blue: {
    bg: 'bg-gradient-to-br from-blue-500 to-blue-600',
    light: 'bg-blue-50',
    badge: 'bg-blue-100 text-blue-700',
  },
  green: {
    bg: 'bg-gradient-to-br from-green-500 to-green-600',
    light: 'bg-green-50',
    badge: 'bg-green-100 text-green-700',
  },
  purple: {
    bg: 'bg-gradient-to-br from-purple-500 to-purple-600',
    light: 'bg-purple-50',
    badge: 'bg-purple-100 text-purple-700',
  },
  orange: {
    bg: 'bg-gradient-to-br from-orange-500 to-orange-600',
    light: 'bg-orange-50',
    badge: 'bg-orange-100 text-orange-700',
  },
};

const PRODUCT_STATUS_LABELS: Record<string, string> = {
  ON_SALE: '在售',
  RESERVED: '已预订',
  SOLD: '已售出',
  DELETED: '已下架',
};

const PRODUCT_STATUS_COLORS: Record<string, string> = {
  ON_SALE: 'bg-green-50 text-green-700',
  RESERVED: 'bg-amber-50 text-amber-700',
  SOLD: 'bg-slate-100 text-slate-700',
  DELETED: 'bg-red-50 text-red-700',
};

const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING: '待发货',
  SHIPPED: '运输中',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
};

const ORDER_STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-amber-50 text-amber-700',
  SHIPPED: 'bg-purple-50 text-purple-700',
  COMPLETED: 'bg-green-50 text-green-700',
  CANCELLED: 'bg-red-50 text-red-700',
};

export const getErrorMessage = (error: unknown, fallback: string): string => {
  if (
    error &&
    typeof error === 'object' &&
    'response' in error &&
    error.response &&
    typeof error.response === 'object' &&
    'data' in error.response &&
    error.response.data &&
    typeof error.response.data === 'object' &&
    'message' in error.response.data &&
    typeof error.response.data.message === 'string'
  ) {
    return error.response.data.message;
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
};

export const buildCategoryChartData = (categories: AdminCategoryListItem[]): CategoryChartItem[] =>
  categories.map((category, index) => ({
    name: category.name,
    value: category.productCount,
    color: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
  }));

export const formatCurrency = (value: number): string => `¥${value.toLocaleString('zh-CN')}`;
export const formatDate = (value: string | Date): string =>
  new Date(value).toLocaleDateString('zh-CN');
export const formatDateTime = (value: string | Date): string =>
  new Date(value).toLocaleString('zh-CN');

export const getProductStatusLabel = (status: ProductStatus | string) =>
  PRODUCT_STATUS_LABELS[status] ?? status;
export const getOrderStatusLabel = (status: OrderStatus | string) =>
  ORDER_STATUS_LABELS[status] ?? status;
export const getProductStatusColor = (status: ProductStatus | string) =>
  PRODUCT_STATUS_COLORS[status] ?? 'bg-slate-100 text-slate-700';
export const getOrderStatusColor = (status: OrderStatus | string) =>
  ORDER_STATUS_COLORS[status] ?? 'bg-slate-100 text-slate-700';

export const PaginationControls: React.FC<{
  page: number;
  total: number;
  pageSize: number;
  onPageChange: React.Dispatch<React.SetStateAction<number>>;
}> = ({ page, total, pageSize, onPageChange }) => {
  if (total <= pageSize) {
    return null;
  }

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="flex items-center justify-center gap-2">
      <button
        onClick={() => onPageChange((current) => Math.max(1, current - 1))}
        disabled={page === 1}
        className="px-4 py-2 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        上一页
      </button>
      <span className="text-sm text-slate-600">
        第 {page} / {totalPages} 页
      </span>
      <button
        onClick={() => onPageChange((current) => Math.min(totalPages, current + 1))}
        disabled={page >= totalPages}
        className="px-4 py-2 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        下一页
      </button>
    </div>
  );
};

export const ModalShell: React.FC<{ children: React.ReactNode; onClose: () => void }> = ({
  children,
  onClose,
}) => (
  <div
    className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
    onClick={onClose}
  >
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      className="bg-white rounded-2xl p-6 w-full max-w-md m-4"
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </motion.div>
  </div>
);

export const ConfirmDialog: React.FC<{
  title: string;
  description: string;
  confirmText: string;
  confirmTone?: 'danger' | 'primary';
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ title, description, confirmText, confirmTone = 'primary', onCancel, onConfirm }) => {
  const confirmClassName =
    confirmTone === 'danger' ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700';

  return (
    <ModalShell onClose={onCancel}>
      <h3 className="text-xl font-bold text-slate-900 mb-2">{title}</h3>
      <p className="text-slate-600 mb-6">{description}</p>
      <div className="flex gap-3">
        <button
          onClick={onCancel}
          className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-colors font-medium"
        >
          取消
        </button>
        <button
          onClick={onConfirm}
          className={`flex-1 px-4 py-2 text-white rounded-xl transition-colors font-medium ${confirmClassName}`}
        >
          {confirmText}
        </button>
      </div>
    </ModalShell>
  );
};
