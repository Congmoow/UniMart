import { useState, FC } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShoppingBag,
  CheckCircle,
  Clock,
  Package,
  ChevronRight,
  Truck,
  XCircle,
  AlertCircle,
  X,
  LucideIcon,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { OrderStatus, OrderWithDetails } from '@unimart/shared';
import { orderApi } from '../api';
import { notify } from '../lib/notify';
import { queryKeys } from '../lib/queryClient';
import { useAuthSession } from '../lib/auth';
import { getUserAvatarUrl, getUserDisplayName } from '../lib/user-display';
import {
  handleAvatarError,
  handleProductImageError,
  PRODUCT_IMAGE_FALLBACK,
} from '../lib/image-fallback';

interface StatusConfig {
  label: string;
  badgeClass: string;
  icon: LucideIcon;
}

const getOrderAmount = (order: OrderWithDetails): number => {
  return order.priceSnapshot ?? order.productPrice ?? order.product?.price ?? 0;
};

const getProductTitle = (order: OrderWithDetails): string => {
  return order.product?.title || order.productTitle || '商品';
};

const getProductImage = (order: OrderWithDetails): string => {
  return order.product?.images?.[0]?.url || order.productImage || PRODUCT_IMAGE_FALLBACK;
};

const getCounterparty = (order: OrderWithDetails, isBuy: boolean) => {
  const otherUser = isBuy ? order.seller : order.buyer;
  const otherName = getUserDisplayName(otherUser, '同学');
  const seed = otherUser?.id || otherUser?.studentId || otherName;
  const avatar =
    getUserAvatarUrl(
      otherUser,
      `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(String(seed))}`,
    ) || '';

  return { otherName, avatar };
};

const getStatusConfig = (status: OrderStatus | string): StatusConfig => {
  switch (status) {
    case 'PENDING':
      return {
        label: '待交易',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
        icon: Clock,
      };
    case 'SHIPPED':
      return {
        label: '进行中',
        badgeClass: 'bg-campus-50 text-campus-700 border-campus-100',
        icon: Truck,
      };
    case 'COMPLETED':
      return {
        label: '已完成',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
        icon: CheckCircle,
      };
    case 'CANCELLED':
      return {
        label: '已取消',
        badgeClass: 'bg-sand text-ink-secondary border-line',
        icon: Package,
      };
    default:
      return {
        label: status,
        badgeClass: 'bg-sand text-ink-secondary border-line',
        icon: Package,
      };
  }
};

const MyOrders: FC = () => {
  const [activeTab, setActiveTab] = useState<'BUY' | 'SELL'>('BUY');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [confirmingOrder, setConfirmingOrder] = useState<OrderWithDetails | null>(null);
  const [confirmLoading, setConfirmLoading] = useState<boolean>(false);
  const [confirmError, setConfirmError] = useState<string>('');
  const [cancelLoading, setCancelLoading] = useState<number | null>(null);
  const [showCancelModal, setShowCancelModal] = useState<boolean>(false);
  const [cancelTarget, setCancelTarget] = useState<OrderWithDetails | null>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuthSession();
  const userId = user?.id ?? 0;
  const pageSize = 50;

  const ordersQueryKey = queryKeys.orders.mine(userId, activeTab, selectedStatus);
  const {
    data: orderPages,
    isLoading: loading,
    error: queryError,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery<OrderWithDetails[]>({
    queryKey: ordersQueryKey,
    enabled: userId > 0,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const status = selectedStatus === 'ALL' ? undefined : selectedStatus;
      const res = await orderApi.getMyOrders(activeTab, status, {
        limit: pageSize,
        offset: Number(pageParam),
      });
      if (!res.success) {
        throw new Error(res.message || '加载订单失败');
      }
      return res.data || [];
    },
    getNextPageParam: (lastPage, _pages, lastPageParam) =>
      lastPage.length === pageSize ? Number(lastPageParam) + pageSize : undefined,
  });

  const orders = orderPages?.pages.flat() ?? [];

  const error = queryError instanceof Error ? queryError.message : '';

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 pt-28 pb-20">
        <div className="mb-7">
          <p className="text-xs font-semibold tracking-[0.16em] text-accent-600 mb-1.5">交易记录</p>
          <h1 className="text-3xl sm:text-[2.15rem] font-bold tracking-tight text-ink">我的订单</h1>
          <p className="text-sm text-ink-secondary mt-1.5">查看买到和卖出的校园交易进度。</p>
        </div>

        {/* Buy / Sell Tabs */}
        <div className="flex items-center gap-6 border-b border-line mb-6">
          {(['BUY', 'SELL'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`pb-3.5 px-1 text-base font-bold transition-colors relative ${
                activeTab === tab ? 'text-ink' : 'text-ink-muted hover:text-ink-secondary'
              }`}
            >
              {tab === 'BUY' ? '我买到的' : '我卖出的'}
              {activeTab === tab && (
                <motion.div
                  layoutId="activeTab"
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent-500 rounded-full"
                />
              )}
            </button>
          ))}
        </div>

        <div className="bg-surface rounded-[1.75rem] shadow-card border border-line overflow-hidden min-h-[520px]">
          <div className="px-4 sm:px-6 py-3.5 border-b border-line bg-canvas/60 flex gap-2 overflow-x-auto no-scrollbar">
            {['ALL', 'PENDING', 'COMPLETED'].map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setSelectedStatus(status)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                  selectedStatus === status
                    ? 'bg-ink text-white'
                    : 'bg-surface text-ink-secondary border border-line hover:border-line-strong hover:text-ink'
                }`}
              >
                {status === 'ALL' ? '全部订单' : status === 'PENDING' ? '待交易' : '已完成'}
              </button>
            ))}
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            {loading ? (
              <div className="text-center py-20 text-ink-muted text-sm">正在加载订单...</div>
            ) : error ? (
              <div className="text-center py-20 text-rose-600 text-sm">{error}</div>
            ) : orders.length > 0 ? (
              orders.map((order, index) => {
                const statusCfg = getStatusConfig(order.status);
                const StatusIcon = statusCfg.icon;
                const isBuy = activeTab === 'BUY';
                const { otherName, avatar } = getCounterparty(order, isBuy);
                const productTitle = getProductTitle(order);
                const productImage = getProductImage(order);
                const orderAmount = getOrderAmount(order);

                return (
                  <motion.div
                    key={order.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(index, 8) * 0.03 }}
                    className="bg-canvas/40 hover:bg-surface rounded-2xl border border-line hover:border-accent-200 p-3.5 sm:p-4 transition-all duration-200 group"
                  >
                    <div className="flex flex-wrap justify-between items-center gap-2 mb-3 pb-3 border-b border-line">
                      <div className="flex items-center gap-2.5 text-xs text-ink-muted">
                        <span className="font-mono font-medium text-ink">#{order.id}</span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {new Date(order.createdAt).toLocaleString('zh-CN')}
                        </span>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${statusCfg.badgeClass}`}
                      >
                        <StatusIcon size={12} />
                        {statusCfg.label}
                      </span>
                    </div>

                    <div className="grid grid-cols-[76px_minmax(0,1fr)] sm:grid-cols-[96px_minmax(0,1fr)] gap-x-3 sm:gap-x-4 gap-y-3 items-start">
                      <div className="w-[76px] h-[76px] sm:w-24 sm:h-24 rounded-xl bg-sand shrink-0 overflow-hidden border border-line">
                        <img
                          src={productImage}
                          alt={productTitle}
                          onError={handleProductImageError}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                      </div>

                      <div className="min-w-0 min-h-[76px]">
                        <div>
                          <div className="flex justify-between items-start gap-3 mb-2">
                            <h3 className="text-sm sm:text-base font-bold text-ink line-clamp-2 leading-snug">
                              {productTitle}
                            </h3>
                            <span className="text-base sm:text-lg font-bold text-accent-600 tabular-nums shrink-0">
                              ¥{orderAmount}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <div className="w-4 h-4 rounded-full bg-sand border border-line overflow-hidden">
                              <img
                                src={avatar}
                                alt=""
                                onError={handleAvatarError}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <span className="text-xs text-ink-secondary">
                              {isBuy ? `卖家：${otherName}` : `买家：${otherName}`}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="col-span-2 flex flex-wrap justify-end gap-2 pt-1 border-t border-line/70">
                        {(order.status === 'PENDING' || order.status === 'SHIPPED') && (
                          <button
                            type="button"
                            className="px-3 py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200/70 text-[11px] font-semibold hover:bg-rose-100 transition-colors inline-flex items-center gap-1.5 disabled:opacity-60"
                            disabled={cancelLoading === order.id}
                            onClick={() => {
                              setCancelTarget(order);
                              setShowCancelModal(true);
                            }}
                          >
                            {cancelLoading === order.id ? (
                              <div className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                            ) : (
                              <XCircle size={14} />
                            )}
                            取消订单
                          </button>
                        )}

                        {isBuy && order.status === 'SHIPPED' && (
                          <button
                            type="button"
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-700 transition-colors inline-flex items-center gap-1.5"
                            onClick={() => {
                              setConfirmError('');
                              setConfirmingOrder(order);
                            }}
                          >
                            <CheckCircle size={14} />
                            确认收货
                          </button>
                        )}

                        <button
                          type="button"
                          className="px-3 py-1.5 rounded-xl bg-ink text-white text-[11px] font-semibold hover:bg-slate-800 transition-colors inline-flex items-center gap-1"
                          onClick={() => navigate(`/order/${order.id}`)}
                        >
                          查看详情 <ChevronRight size={14} />
                        </button>
                      </div>
                    </div>
                  </motion.div>
                );
              })
            ) : (
              <div className="text-center py-20">
                <div className="w-14 h-14 bg-sand rounded-2xl flex items-center justify-center mx-auto mb-4 text-ink-muted">
                  <ShoppingBag size={26} />
                </div>
                <p className="text-sm text-ink-secondary">暂无相关订单记录</p>
              </div>
            )}
          </div>
          {hasNextPage && (
            <div className="border-t border-line px-5 py-4 text-center">
              <button
                type="button"
                disabled={isFetchingNextPage}
                onClick={() => void fetchNextPage()}
                className="px-5 py-2 rounded-full border border-line-strong text-sm font-medium text-ink-secondary hover:text-ink hover:bg-sand transition-colors disabled:opacity-60"
              >
                {isFetchingNextPage ? '加载中...' : '加载更多订单'}
              </button>
            </div>
          )}
        </div>
      </main>

      <Footer />

      {/* Confirm Receipt Modal */}
      <AnimatePresence>
        {confirmingOrder && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.95 }}
              className="w-full max-w-md bg-surface rounded-3xl shadow-modal border border-line p-6 sm:p-7 relative"
            >
              <button
                type="button"
                aria-label="关闭"
                className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-full hover:bg-sand text-ink-muted hover:text-ink transition-colors"
                onClick={() => !confirmLoading && setConfirmingOrder(null)}
              >
                <X size={16} />
              </button>

              <div className="flex items-start gap-3.5 mb-5">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <CheckCircle size={20} />
                </div>
                <div className="text-left pr-6">
                  <h3 className="text-base font-bold text-ink">确认已收货？</h3>
                  <p className="text-xs text-ink-secondary mt-1 leading-relaxed">
                    确认后订单状态将变为“已完成”，无法再次修改。
                  </p>
                </div>
              </div>

              <div className="bg-canvas border border-line rounded-2xl px-4 py-3 text-left text-sm mb-4">
                <div className="line-clamp-1 font-semibold text-ink mb-1">
                  {getProductTitle(confirmingOrder)}
                </div>
                <div className="flex justify-between text-xs text-ink-muted tabular-nums">
                  <span>
                    金额：
                    <span className="font-semibold text-accent-600">
                      ¥{getOrderAmount(confirmingOrder)}
                    </span>
                  </span>
                  <span>{new Date(confirmingOrder.createdAt).toLocaleString('zh-CN')}</span>
                </div>
              </div>

              {confirmError && (
                <div className="mb-3 text-xs text-rose-600 font-medium">{confirmError}</div>
              )}

              <div className="flex justify-end gap-3 mt-5">
                <button
                  type="button"
                  className="px-5 py-2.5 rounded-full bg-sand text-ink text-sm font-medium hover:bg-slate-200/80 transition-colors"
                  onClick={() => !confirmLoading && setConfirmingOrder(null)}
                >
                  再想想
                </button>
                <button
                  type="button"
                  className="px-5 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors disabled:opacity-60"
                  disabled={confirmLoading}
                  onClick={async () => {
                    if (!confirmingOrder) return;
                    try {
                      setConfirmLoading(true);
                      setConfirmError('');
                      const res = await orderApi.complete(confirmingOrder.id);
                      if (res.success && res.data) {
                        void queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
                        void queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
                        void queryClient.invalidateQueries({ queryKey: queryKeys.favorites.all });
                        setConfirmingOrder(null);
                      } else {
                        setConfirmError(res.message || '确认收货失败，请稍后重试');
                      }
                    } catch {
                      setConfirmError('确认收货失败，请稍后重试');
                    } finally {
                      setConfirmLoading(false);
                    }
                  }}
                >
                  {confirmLoading ? '确认中...' : '确认收货'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Cancel Order Modal */}
      <AnimatePresence>
        {showCancelModal && cancelTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 backdrop-blur-sm px-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="w-full max-w-sm bg-surface border border-line rounded-3xl shadow-modal p-6 sm:p-7 text-center"
            >
              <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <AlertCircle size={24} />
              </div>
              <h3 className="text-lg font-bold text-ink mb-2">确定要取消订单吗？</h3>
              <p className="text-ink-secondary text-sm leading-relaxed mb-6">
                取消后订单将无法恢复，如果卖家已经准备交接，请先通过聊天沟通协商。
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    if (cancelLoading) return;
                    setShowCancelModal(false);
                    setCancelTarget(null);
                  }}
                  className="flex-1 py-2.5 bg-sand hover:bg-slate-200/80 text-ink rounded-full text-sm font-medium transition-colors"
                >
                  暂不取消
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!cancelTarget) return;
                    try {
                      setCancelLoading(cancelTarget.id);
                      const res = await orderApi.cancel(cancelTarget.id);
                      if (res.success && res.data) {
                        void queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
                        void queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
                        void queryClient.invalidateQueries({ queryKey: queryKeys.favorites.all });
                        setShowCancelModal(false);
                        setCancelTarget(null);
                      } else {
                        notify.error(res.message || '取消订单失败');
                      }
                    } catch {
                      notify.error('取消订单失败，请稍后重试');
                    } finally {
                      setCancelLoading(null);
                    }
                  }}
                  disabled={cancelLoading !== null}
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-full text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {cancelLoading && (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  )}
                  确认取消
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default MyOrders;
