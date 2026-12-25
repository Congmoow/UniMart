import React, { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { AdminProductListItem } from '@unimart/shared';
import { adminApi } from '../../api';
import {
  ConfirmDialog,
  formatCurrency,
  formatDate,
  getErrorMessage,
  getProductStatusColor,
  getProductStatusLabel,
  PaginationControls,
  type AdminToast,
} from './shared';

export const AdminProductsTab: React.FC<{ searchKeyword: string; toast: AdminToast }> = ({
  searchKeyword,
  toast,
}) => {
  const [products, setProducts] = useState<AdminProductListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<number | null>(null);
  const pageSize = 20;

  const loadProducts = useCallback(async () => {
    try {
      setLoading(true);
      const response = await adminApi.getAllProducts({
        page,
        pageSize,
        keyword: searchKeyword || undefined,
      });

      if (response.success) {
        setProducts(response.data.products);
        setTotal(response.data.total);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '加载商品列表失败'));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, searchKeyword, toast]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const deleteProduct = async (productId: number) => {
    try {
      const response = await adminApi.deleteProduct(productId);
      if (!response.success) {
        toast.error('删除商品失败');
        return;
      }

      toast.success('商品已删除');
      setShowDeleteConfirm(null);
      await loadProducts();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除商品失败'));
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-slate-500">加载中...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-slate-900">商品管理</h2>
        <span className="text-sm text-slate-500">共 {total} 件商品</span>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        {products.length === 0 ? (
          <div className="text-center py-12 text-slate-400">暂无商品数据</div>
        ) : (
          <table className="w-full">
            <thead className="bg-slate-50 border-b border-slate-100">
              <tr>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                  商品 ID
                </th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                  商品名称
                </th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                  卖家 ID
                </th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">价格</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">状态</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">浏览量</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                  发布时间
                </th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((product) => (
                <tr key={product.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-6 py-4 text-sm text-slate-900">#{product.id}</td>
                  <td className="px-6 py-4 text-sm text-slate-900 font-medium max-w-xs truncate">
                    {product.title}
                  </td>
                  <td className="px-6 py-4 text-sm text-slate-600">#{product.sellerId}</td>
                  <td className="px-6 py-4 text-sm text-slate-900 font-semibold">
                    {formatCurrency(product.price)}
                  </td>
                  <td className="px-6 py-4">
                    <span
                      className={`inline-flex px-3 py-1 rounded-full text-xs font-medium ${getProductStatusColor(product.status)}`}
                    >
                      {getProductStatusLabel(product.status)}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm text-slate-500">{product.viewCount}</td>
                  <td className="px-6 py-4 text-sm text-slate-500">
                    {formatDate(product.createdAt)}
                  </td>
                  <td className="px-6 py-4">
                    <button
                      onClick={() => setShowDeleteConfirm(product.id)}
                      className="p-2 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 size={16} className="text-red-600" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <PaginationControls page={page} total={total} pageSize={pageSize} onPageChange={setPage} />

      {showDeleteConfirm !== null && (
        <ConfirmDialog
          title="确认删除"
          description="确定要删除这件商品吗？该操作无法撤销。"
          confirmText="删除"
          confirmTone="danger"
          onCancel={() => setShowDeleteConfirm(null)}
          onConfirm={() => void deleteProduct(showDeleteConfirm)}
        />
      )}
    </div>
  );
};
