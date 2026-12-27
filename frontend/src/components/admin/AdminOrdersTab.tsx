import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminOrderListItem, OrderReport } from '@unimart/shared';
import { adminApi } from '../../api';
import { orderInteractionsApi } from '../../api/orderInteractions';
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
  const [reports, setReports] = useState<OrderReport[]>([]);
  const [reportsPage, setReportsPage] = useState(1);
  const [reportsTotal, setReportsTotal] = useState(0);
  const [reportsLoading, setReportsLoading] = useState(true);
  const ordersRequestId = React.useRef(0);
  const reportsRequestId = React.useRef(0);
  const feedbackRef = useRef<HTMLDivElement>(null);

  const loadOrders = useCallback(async () => {
    const requestId = ++ordersRequestId.current;
    try {
      setLoading(true);
      const response = await adminApi.getAllOrders({
        page,
        pageSize,
        keyword: searchKeyword || undefined,
      });

      if (requestId === ordersRequestId.current && response.success) {
        setOrders(response.data.orders);
        setTotal(response.data.total);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '加载订单列表失败'));
    } finally {
      if (requestId === ordersRequestId.current) setLoading(false);
    }
  }, [page, pageSize, searchKeyword, toast]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    setPage(1);
    setReportsPage(1);
  }, [searchKeyword]);

  const loadReports = useCallback(async () => {
    const requestId = ++reportsRequestId.current;
    try {
      setReportsLoading(true);
      const response = await orderInteractionsApi.listReports({
        page: reportsPage,
        pageSize,
        keyword: searchKeyword || undefined,
      });
      if (requestId === reportsRequestId.current && response.success && response.data) {
        setReports(response.data.reports || []);
        setReportsTotal(response.data.total || 0);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '加载订单反馈失败'));
    } finally {
      if (requestId === reportsRequestId.current) setReportsLoading(false);
    }
  }, [pageSize, reportsPage, searchKeyword, toast]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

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
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-sm font-semibold text-slate-900">订单列表</h2>
            <button
              type="button"
              onClick={() =>
                feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }
              className="text-xs font-medium text-accent-600 hover:text-accent-700 whitespace-nowrap"
            >
              查看反馈
            </button>
          </div>
          <span className="text-xs text-slate-500 tabular-nums shrink-0">共 {total} 笔订单</span>
        </div>

        {orders.length === 0 ? (
          <div className="text-center py-14 text-slate-400 text-sm">暂无订单数据</div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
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
            <div className="md:hidden divide-y divide-slate-100">
              {orders.map((order) => {
                const tone = getOrderStatusTone(order.status);
                return (
                  <article key={order.id} className="px-4 py-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500 mb-1">订单编号</p>
                        <p className="font-mono text-sm font-semibold text-slate-900 break-all">
                          {order.orderNo}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-medium shrink-0 ${tone.text}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${tone.dot}`} />
                        {getOrderStatusLabel(order.status)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                      <div className="min-w-0">
                        <p className="text-slate-400">商品</p>
                        <p className="text-slate-700 font-mono break-all">#{order.productId}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-slate-400">金额</p>
                        <p className="text-slate-900 font-semibold">
                          {formatCurrency(order.priceSnapshot)}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-slate-400">买家</p>
                        <p className="text-slate-700 font-mono break-all">#{order.buyerId}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-slate-400">卖家</p>
                        <p className="text-slate-700 font-mono break-all">#{order.sellerId}</p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-500">
                      创建时间 {formatDateTime(order.createdAt)}
                    </p>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>

      <PaginationControls page={page} total={total} pageSize={pageSize} onPageChange={setPage} />

      <div
        ref={feedbackRef}
        className="scroll-mt-20 bg-white rounded-xl border border-slate-200/90 overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200/80 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">订单反馈</h2>
          <span className="text-xs text-slate-500 tabular-nums">共 {reportsTotal} 条</span>
        </div>
        {reportsLoading ? (
          <div className="p-8 text-center text-sm text-slate-400">正在加载反馈...</div>
        ) : reports.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">暂无订单反馈</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {reports.map((report) => (
              <div key={report.id} className="px-5 py-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-mono text-slate-900">
                    {report.orderNo} · 反馈 #{report.id}
                  </span>
                  <span>{formatDateTime(report.createdAt)}</span>
                </div>
                <p className="text-sm leading-relaxed text-slate-700 whitespace-pre-wrap break-all">
                  {report.reason}
                </p>
                <p className="text-[11px] text-slate-400">反馈人 #{report.reporterId}</p>
              </div>
            ))}
          </div>
        )}
        <PaginationControls
          page={reportsPage}
          total={reportsTotal}
          pageSize={pageSize}
          onPageChange={setReportsPage}
        />
      </div>
    </div>
  );
};
