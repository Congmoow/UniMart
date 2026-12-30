import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import type { OrderWithDetails } from '@unimart/shared';
import { orderApi } from '../api';
import { useAuthSession } from '../lib/auth';
import { queryKeys } from '../lib/queryClient';
import { getOrderStatusLabel } from '../lib/order-status';
import { getDisplayAvatar, getUserDisplayName } from '../lib/user-display';
import {
  handleAvatarError,
  handleProductImageError,
  PRODUCT_IMAGE_FALLBACK,
} from '../lib/image-fallback';
import AccountLayout, { AccountHeading } from '../components/AccountLayout';
import OrderDecision, { type OrderAction } from '../components/OrderDecision';
import { Notice } from '../components/Surface';
import handoff from '../assets/campus/order.webp';

const states = ['ALL', 'PENDING', 'SHIPPED', 'COMPLETED', 'CANCELLED'];
export default function MyOrders() {
  const { user } = useAuthSession();
  const [params, update] = useSearchParams();
  const role = params.get('role') === 'SELL' ? 'SELL' : 'BUY';
  const buying = role === 'BUY';
  const status = states.find((v) => v === params.get('status')) ?? 'ALL';
  const [confirm, setConfirm] = useState<{ action: OrderAction; order: OrderWithDetails } | null>(
    null,
  );
  const query = useInfiniteQuery({
    queryKey: queryKeys.orders.mine(user?.id ?? 0, role, status),
    enabled: !!user?.id,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const res = await orderApi.getMyOrders(role, status === 'ALL' ? undefined : status, {
        limit: 50,
        offset: pageParam,
      });
      if (!res.success) throw Error(res.message || '加载订单失败');
      return res.data ?? [];
    },
    getNextPageParam: (last, _, offset) => (last.length === 50 ? offset + 50 : undefined),
  });
  const items = query.data?.pages.flat() ?? [];
  return (
    <AccountLayout area="我的订单">
      <AccountHeading title="我的订单" summary="管理你买到和卖出的校园交易。" image={handoff} />
      <div className="paper account-paper">
        <div className="tab-line">
          <button aria-pressed={buying} onClick={() => update({ role: 'BUY', status })}>
            我买到的
          </button>
          <button aria-pressed={!buying} onClick={() => update({ role: 'SELL', status })}>
            我卖出的
          </button>
        </div>
        <div className="filter-pills">
          {states.map((key) => (
            <button
              key={key}
              aria-pressed={status === key}
              onClick={() => update({ role, status: key })}
            >
              {key === 'ALL' ? (
                <>
                  全部<span className="sr-only sm:not-sr-only">订单</span>
                </>
              ) : (
                getOrderStatusLabel(key)
              )}
            </button>
          ))}
        </div>
        {query.isLoading ? (
          <Notice title="正在加载订单" busy />
        ) : query.isError && !items.length ? (
          <Notice title="无法加载订单" retry={() => void query.refetch()} />
        ) : items.length === 0 ? (
          <Notice
            title={
              status === 'ALL' ? '暂时没有订单' : '没有' + getOrderStatusLabel(status) + '的订单'
            }
            action={
              status !== 'ALL' ? (
                <button className="action" onClick={() => update({ role })}>
                  查看全部订单
                </button>
              ) : (
                <Link className="action primary" to={buying ? '/market' : '/publish'}>
                  {buying ? '逛逛集市' : '发布闲置'}
                </Link>
              )
            }
          />
        ) : (
          <div className="order-list">
            {items.map((order) => {
              const partner = buying ? order.seller : order.buyer;
              const partnerId = buying ? order.sellerId : order.buyerId;
              const active = ['PENDING', 'SHIPPED'].includes(order.status);
              const task =
                buying && order.status === 'SHIPPED'
                  ? 'complete'
                  : !buying && order.status === 'PENDING'
                    ? 'ship'
                    : null;
              return (
                <article key={order.id}>
                  <header>
                    <span>订单号 {order.orderNo || order.id}</span>
                    <time>{new Date(order.createdAt).toLocaleString('zh-CN')}</time>
                    <b data-state={order.status}>{getOrderStatusLabel(order.status)}</b>
                  </header>
                  <div className="order-row">
                    <Link
                      state={{ fromList: true }}
                      to={'/order/' + order.id}
                      className="purchase-line"
                    >
                      <img
                        src={
                          order.product?.images?.[0]?.url ||
                          order.productImage ||
                          PRODUCT_IMAGE_FALLBACK
                        }
                        alt=""
                        onError={handleProductImageError}
                      />
                      <div>
                        <h3>{order.product?.title || order.productTitle || '商品'}</h3>
                        <span>
                          <img
                            src={getDisplayAvatar(partner, partnerId)}
                            alt=""
                            onError={handleAvatarError}
                          />
                          {buying ? '卖家' : '买家'} ·{' '}
                          {getUserDisplayName(partner, buying ? order.sellerName : order.buyerName)}
                        </span>
                        <span>
                          <MapPin size={15} />
                          {order.meetLocation || '地点待商定'}
                        </span>
                      </div>
                      <b className="price">
                        ¥{order.priceSnapshot ?? order.productPrice ?? order.product?.price}
                      </b>
                    </Link>
                    <div className="row-actions">
                      {active && (
                        <button
                          className="text-action"
                          onClick={() => setConfirm({ action: 'cancel', order })}
                        >
                          取消订单
                        </button>
                      )}
                      <Link
                        state={{ fromList: true }}
                        className="action small"
                        to={'/order/' + order.id}
                      >
                        查看详情
                      </Link>
                      {task && (
                        <button
                          className="action primary small"
                          onClick={() => setConfirm({ action: task, order })}
                        >
                          {task === 'complete' ? '确认收货' : '确认交接'}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {query.hasNextPage && (
          <button
            className="action mt-5 w-full"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage
              ? '加载中…'
              : query.isFetchNextPageError
                ? '加载失败，点此重试'
                : '加载更多订单'}
          </button>
        )}
      </div>
      {confirm && <OrderDecision {...confirm} onClose={() => setConfirm(null)} />}
    </AccountLayout>
  );
}
