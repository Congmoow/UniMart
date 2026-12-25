import React, { useCallback, useEffect, useState } from 'react';
import type { AdminOrderListItem } from '@unimart/shared';
import { adminApi } from '../../api';
import {
  formatCurrency,
  formatDateTime,
  getErrorMessage,
  getOrderStatusColor,
  getOrderStatusLabel,
  PaginationControls,
  type AdminToast,
} from './shared';

export const AdminOrdersTab: React.FC<{ searchKeyword: string; toast: AdminToast }> = ({
  searchKeyword,
  toast,
}) => {
  const [orders, setOrders] = useState<AdminOrderListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 20;

  const loadOrders = useCallback(async () => {
    try {
      setLoading(true);
      const response = await adminApi.getAllOrders({
        page,
        pageSize,
        keyword: searchKeyword || undefined,
      });

      if (response.success) {
        setOrders(response.data.orders);
        setTotal(response.data.total);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '加载订单列表失败'));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, searchKeyword, toast]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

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
        <h2 className="text-2xl font-bold text-slate-900">订单管理</h2>
        <span className="text-sm text-slate-500">共 {total} 笔订单</span>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        {orders.length === 0 ? (
          <div className="text-center py-12 text-slate-400">暂无订单数据</div>
        ) : (
          <table className="w-full">
            <thead className="bg-slate-50 border-b border-slate-100">
              <tr>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                  订单编号
                </th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                  买家 ID
                </th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                  卖家 ID
                </th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                  商品 ID
                </th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">金额</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">状态</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                  创建时间
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((order) => (
                <tr key={order.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-6 py-4 text-sm text-slate-900 font-mono">{order.orderNo}</td>
                  <td className="px-6 py-4 text-sm text-slate-900">#{order.buyerId}</td>
                  <td className="px-6 py-4 text-sm text-slate-900">#{order.sellerId}</td>
                  <td className="px-6 py-4 text-sm text-slate-600">#{order.productId}</td>
                  <td className="px-6 py-4 text-sm text-slate-900 font-semibold">
                    {formatCurrency(order.priceSnapshot)}
                  </td>
                  <td className="px-6 py-4">
                    <span
                      className={`inline-flex px-3 py-1 rounded-full text-xs font-medium ${getOrderStatusColor(order.status)}`}
                    >
                      {getOrderStatusLabel(order.status)}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm text-slate-500">
                    {formatDateTime(order.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <PaginationControls page={page} total={total} pageSize={pageSize} onPageChange={setPage} />
    </div>
  );
};
