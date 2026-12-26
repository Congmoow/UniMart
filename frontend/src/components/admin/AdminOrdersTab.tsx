import React, { useCallback, useEffect, useState } from 'react';
import type { AdminOrderListItem } from '@unimart/shared';
import { adminApi } from '../../api';
import {
  formatCurrency,
  formatDateTime,
  getErrorMessage,
  getOrderStatusLabel,
  getOrderStatusTone,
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
      <div className="bg-white border border-slate-200/90 rounded-xl p-10 text-center text-sm text-slate-400">
        正在加载订单数据...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200/90 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/80 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">订单列表</h2>
          <span className="text-xs text-slate-500 tabular-nums">共 {total} 笔订单</span>
        </div>

        {orders.length === 0 ? (
          <div className="text-center py-14 text-slate-400 text-sm">暂无订单数据</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/80 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">订单编号</th>
                  <th className="px-5 py-3">买家</th>
                  <th className="px-5 py-3">卖家</th>
                  <th className="px-5 py-3">商品</th>
                  <th className="px-5 py-3">金额</th>
                  <th className="px-5 py-3">状态</th>
                  <th className="px-5 py-3">创建时间</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {orders.map((order) => {
                  const tone = getOrderStatusTone(order.status);
                  return (
                    <tr key={order.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3 font-mono text-xs font-medium text-slate-900">
                        {order.orderNo}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-600 tabular-nums">
                        #{order.buyerId}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-600 tabular-nums">
                        #{order.sellerId}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-500 tabular-nums">
                        #{order.productId}
                      </td>
                      <td className="px-5 py-3 font-semibold text-slate-900 tabular-nums">
                        {formatCurrency(order.priceSnapshot)}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium ${tone.text}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${tone.dot}`} />
                          {getOrderStatusLabel(order.status)}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-slate-500 tabular-nums">
                        {formatDateTime(order.createdAt)}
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
    </div>
  );
};
