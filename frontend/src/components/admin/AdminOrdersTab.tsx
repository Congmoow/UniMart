import { useState } from 'react';
import { MessageSquareText } from 'lucide-react';
import type { AdminOrderListItem } from '@unimart/shared';
import { adminApi } from '../../api';
import { orderInteractionsApi } from '../../api/orderInteractions';
import { getOrderStatusLabel } from '../../lib/order-status';
import { Modal } from '../Surface';
import { AdminBlock, formatCurrency, time, useAdminPage } from './shared';

function Reports({ keyword, order }: { keyword: string; order?: AdminOrderListItem }) {
  const { query, pagination } = useAdminPage('reports', keyword, orderInteractionsApi.listReports);
  return (
    <AdminBlock
      title={order ? '反馈记录' : `订单反馈${query.data ? ' · ' + query.data.total + ' 条' : ''}`}
      query={query}
      empty={query.data?.total === 0}
      emptyTitle={keyword ? '该订单号下暂无反馈' : '暂时没有反馈记录'}
    >
      {(data) => {
        const reports = order
          ? data.reports.filter((report) => report.orderId === order.id)
          : data.reports;
        return (
          <>
            <ol className="admin-reports">
              {reports.map((r) => (
                <li key={r.id}>
                  <header>
                    <span>
                      <MessageSquareText size={17} />
                      <strong>{r.orderNo}</strong>
                    </span>
                    <time>{time(r.createdAt)}</time>
                  </header>
                  <p>{r.reason}</p>
                  <small>
                    反馈 #{r.id} · 反馈人 #{r.reporterId}
                  </small>
                </li>
              ))}
              {!reports.length && <li>本页没有该订单的反馈</li>}
            </ol>
            {pagination}
          </>
        );
      }}
    </AdminBlock>
  );
}

export function AdminOrdersTab({ searchKeyword }: { searchKeyword: string }) {
  const { query, pagination } = useAdminPage('orders', searchKeyword, adminApi.getAllOrders);
  const [target, setTarget] = useState<AdminOrderListItem | null>(null);
  return (
    <>
      <AdminBlock
        title={query.data ? `共 ${query.data.total} 笔订单` : '订单列表'}
        query={query}
        empty={query.data?.total === 0}
        emptyTitle={searchKeyword ? '没找到匹配的订单' : '还没有订单'}
      >
        {(data) => (
          <>
            <table className="admin-table" aria-label="订单列表">
              <thead>
                <tr>
                  <th>订单编号 / 创建时间</th>
                  <th>商品</th>
                  <th>买家</th>
                  <th>卖家</th>
                  <th>下单金额</th>
                  <th>状态</th>
                  <th>反馈</th>
                </tr>
              </thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <strong>{o.orderNo}</strong>
                      <small>{time(o.createdAt)}</small>
                    </td>
                    <td data-label="商品">#{o.productId}</td>
                    <td data-label="买家">#{o.buyerId}</td>
                    <td data-label="卖家">#{o.sellerId}</td>
                    <td data-label="下单金额">
                      <strong>{formatCurrency(o.priceSnapshot)}</strong>
                    </td>
                    <td data-label="状态">
                      <span className="admin-tag" data-status={o.status}>
                        {getOrderStatusLabel(o.status)}
                      </span>
                    </td>
                    <td>
                      <button className="action small" onClick={() => setTarget(o)}>
                        查看反馈
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pagination}
          </>
        )}
      </AdminBlock>
      <Reports keyword={searchKeyword} />
      {target && (
        <Modal title="订单反馈" wide onClose={() => setTarget(null)}>
          <div className="admin-prompt">
            <strong>{target.orderNo}</strong>
            <p>
              商品 #{target.productId} · 买家 #{target.buyerId} · 卖家 #{target.sellerId}
            </p>
            <Reports keyword={target.orderNo} order={target} />
          </div>
        </Modal>
      )}
    </>
  );
}
