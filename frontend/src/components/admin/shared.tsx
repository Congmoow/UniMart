import React from 'react';
import { motion } from 'framer-motion';
import type { AdminCategoryListItem, OrderStatus, ProductStatus } from '@unimart/shared';
import type { useToast } from '../../hooks/useToast';

export type AdminToast = ReturnType<typeof useToast>;

export type CategoryChartItem = {
  name: string;
  value: number;
  color: string;
};

// Restrained Enterprise Data Palette
export const CATEGORY_COLORS = [
  '#2563EB', // Royal Blue
  '#0EA5E9', // Sky
  '#6366F1', // Indigo
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#EC4899', // Rose
  '#94A3B8', // Slate
];

const PRODUCT_STATUS_LABELS: Record<string, string> = {
  ON_SALE: '在售',
  RESERVED: '已预订',
  SOLD: '已售出',
  DELETED: '已下架',
};

const PRODUCT_STATUS_DOTS: Record<string, { dot: string; text: string }> = {
  ON_SALE: { dot: 'bg-emerald-500', text: 'text-emerald-700' },
  RESERVED: { dot: 'bg-amber-500', text: 'text-amber-700' },
  SOLD: { dot: 'bg-slate-400', text: 'text-slate-600' },
  DELETED: { dot: 'bg-rose-500', text: 'text-rose-700' },
};

const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING: '待发货',
  SHIPPED: '运输中',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
};

const ORDER_STATUS_DOTS: Record<string, { dot: string; text: string }> = {
  PENDING: { dot: 'bg-amber-500', text: 'text-amber-700' },
  SHIPPED: { dot: 'bg-blue-500', text: 'text-blue-700' },
  COMPLETED: { dot: 'bg-emerald-500', text: 'text-emerald-700' },
  CANCELLED: { dot: 'bg-slate-400', text: 'text-slate-500' },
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
export const getProductStatusTone = (status: ProductStatus | string) =>
  PRODUCT_STATUS_DOTS[status] ?? { dot: 'bg-slate-400', text: 'text-slate-600' };
export const getOrderStatusTone = (status: OrderStatus | string) =>
  ORDER_STATUS_DOTS[status] ?? { dot: 'bg-slate-400', text: 'text-slate-600' };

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
    <div className="flex items-center justify-between pt-2 text-xs text-slate-500">
      <span className="tabular-nums">
        第 <span className="font-semibold text-slate-900">{page}</span> / {totalPages} 页
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange((current) => Math.max(1, current - 1))}
          disabled={page === 1}
          className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
        >
          上一页
        </button>
        <button
          type="button"
          onClick={() => onPageChange((current) => Math.min(totalPages, current + 1))}
          disabled={page >= totalPages}
          className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
        >
          下一页
        </button>
      </div>
    </div>
  );
};

export const ModalShell: React.FC<{ children: React.ReactNode; onClose: () => void }> = ({
  children,
  onClose,
}) => (
  <div
    className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center z-50 p-4"
    onClick={onClose}
  >
    <motion.div
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.15 }}
      className="bg-white border border-slate-200 rounded-xl shadow-modal p-6 w-full max-w-md"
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
    confirmTone === 'danger' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-slate-900 hover:bg-slate-800';

  return (
    <ModalShell onClose={onCancel}>
      <h3 className="text-base font-semibold text-slate-900 mb-1.5">{title}</h3>
      <p className="text-sm text-slate-500 mb-6 leading-relaxed">{description}</p>
      <div className="flex justify-end gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-sm transition-colors font-medium"
        >
          取消
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`px-4 py-2 text-white rounded-lg text-sm transition-colors font-medium ${confirmClassName}`}
        >
          {confirmText}
        </button>
      </div>
    </ModalShell>
  );
};
