import React, { useCallback, useEffect, useState } from 'react';
import type { AdminProductListItem } from '@unimart/shared';
import { adminApi } from '../../api';
import {
  ConfirmDialog,
  formatCurrency,
  formatDate,
  getErrorMessage,
  getProductStatusLabel,
  getProductStatusTone,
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
      <div className="bg-white border border-slate-200/90 rounded-xl p-10 text-center text-sm text-slate-400">
        正在加载商品数据...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200/90 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/80 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">商品列表</h2>
          <span className="text-xs text-slate-500 tabular-nums">共 {total} 件商品</span>
        </div>

        {products.length === 0 ? (
          <div className="text-center py-14 text-slate-400 text-sm">暂无商品数据</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/80 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">ID</th>
                  <th className="px-5 py-3">商品名称</th>
                  <th className="px-5 py-3">卖家</th>
                  <th className="px-5 py-3">价格</th>
                  <th className="px-5 py-3">状态</th>
                  <th className="px-5 py-3">浏览</th>
                  <th className="px-5 py-3">发布时间</th>
                  <th className="px-5 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {products.map((product) => {
                  const tone = getProductStatusTone(product.status);
                  return (
                    <tr key={product.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3 font-mono text-xs text-slate-400 tabular-nums">
                        #{product.id}
                      </td>
                      <td className="px-5 py-3 font-medium text-slate-900 max-w-xs truncate">
                        {product.title}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-500 tabular-nums">
                        #{product.sellerId}
                      </td>
                      <td className="px-5 py-3 font-semibold text-slate-900 tabular-nums">
                        {formatCurrency(product.price)}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium ${tone.text}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${tone.dot}`} />
                          {getProductStatusLabel(product.status)}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-slate-500 tabular-nums">{product.viewCount}</td>
                      <td className="px-5 py-3 text-slate-500 tabular-nums">
                        {formatDate(product.createdAt)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setShowDeleteConfirm(product.id)}
                          className="px-2.5 py-1 rounded-md text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors"
                        >
                          删除
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <PaginationControls page={page} total={total} pageSize={pageSize} onPageChange={setPage} />

      {showDeleteConfirm !== null && (
        <ConfirmDialog
          title="确认删除商品"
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
