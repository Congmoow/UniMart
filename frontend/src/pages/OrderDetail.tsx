import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { motion, AnimatePresence } from 'framer-motion';
import LazyLottie from '../components/LazyLottie';
import {
  ChevronLeft,
  Package,
  Clock,
  MessageCircle,
  CheckCircle,
  Truck,
  Copy,
  AlertCircle,
  XCircle,
} from 'lucide-react';
import { orderApi } from '../api';
import { orderInteractionsApi } from '../api/orderInteractions';
import { getCurrentUser } from '../lib/auth';
import { notify } from '../lib/notify';
import { appQueryClient, queryKeys } from '../lib/queryClient';
import type { OrderStatus, OrderWithDetails } from '@unimart/shared';
import { getUserAvatarUrl, getUserDisplayName } from '../lib/user-display';
import {
  handleAvatarError,
  handleProductImageError,
  PRODUCT_IMAGE_FALLBACK,
} from '../lib/image-fallback';

type StatusAnimationModule = { default: Record<string, unknown> };

const loadStatusAnimation = (status: OrderStatus): Promise<StatusAnimationModule> | null => {
  switch (status) {
    case 'PENDING':
      return import('../assets/package-opening.json');
    case 'SHIPPED':
      return import('../assets/Delivery-truck.json');
    case 'COMPLETED':
      return import('../assets/Food-delivered.json');
    default:
      return null;
  }
};

const formatOrderRemark = (remark: string): string =>
  remark
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [key, value] = part.split('=');
      if (key === 'tradeMethod')
        return `交易方式：${value === 'delivery' ? '送货上门' : '线下自提'}`;
      if (key === 'paymentMethod')
        return `付款方式：${value === 'offline' ? '线下付款' : value === 'online' ? '在线付款' : value || '线下协商'}`;
      return part;
    })
    .join('，');

interface StatusConfig {
  label: string;
  desc: string;
  badgeClass: string;
  iconBg: string;
  icon: React.ElementType;
  progress: number;
}

const getStatusConfig = (status: OrderStatus | string): StatusConfig => {
  switch (status) {
    case 'PENDING':
      return {
        label: '待交易',
        desc: '等待双方确认线下交接时间与地点，请保持沟通。',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
        iconBg: 'bg-amber-100 text-amber-700',
        icon: Clock,
        progress: 1,
      };
    case 'SHIPPED':
      return {
        label: '交易中',
        desc: '卖家已发货或备妥交接，验货无误后请及时确认收货。',
        badgeClass: 'bg-campus-50 text-campus-700 border-campus-100',
        iconBg: 'bg-campus-100 text-campus-700',
        icon: Truck,
        progress: 2,
      };
    case 'COMPLETED':
      return {
        label: '已完成',
        desc: '本次交易已顺利完成，感谢使用 UniMart。',
        badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200/80',
        iconBg: 'bg-emerald-100 text-emerald-700',
        icon: CheckCircle,
        progress: 3,
      };
    case 'CANCELLED':
      return {
        label: '已取消',
        desc: '该订单已取消，如需购买请重新下单。',
        badgeClass: 'bg-sand text-ink-secondary border-line',
        iconBg: 'bg-sand text-ink-muted',
        icon: Package,
        progress: 0,
      };
    default:
      return {
        label: status,
        desc: '当前状态暂不可识别。',
        badgeClass: 'bg-sand text-ink-secondary border-line',
        iconBg: 'bg-sand text-ink-muted',
        icon: Package,
        progress: 0,
      };
  }
};

const OrderDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [order, setOrder] = useState<OrderWithDetails | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [confirmLoading, setConfirmLoading] = useState<boolean>(false);
  const [shipLoading, setShipLoading] = useState<boolean>(false);
  const [cancelLoading, setCancelLoading] = useState<boolean>(false);
  const [showCancelModal, setShowCancelModal] = useState<boolean>(false);
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  const [reportReason, setReportReason] = useState<string>('');
  const [reportSubmitted, setReportSubmitted] = useState<boolean>(false);
  const [reportLoading, setReportLoading] = useState<boolean>(false);
  const [reportError, setReportError] = useState<string>('');
  const [reportId, setReportId] = useState<number | null>(null);
  const [statusAnimationData, setStatusAnimationData] = useState<Record<string, unknown> | null>(
    null,
  );

  useEffect(() => {
    if (!order) {
      setStatusAnimationData(null);
      return;
    }
    const loader = loadStatusAnimation(order.status as OrderStatus);
    if (!loader) {
      setStatusAnimationData(null);
      return;
    }
    let cancelled = false;
    void loader
      .then((mod) => {
        if (!cancelled) setStatusAnimationData(mod.default);
      })
      .catch(() => {
        if (!cancelled) setStatusAnimationData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [order]);

  useEffect(() => {
    let cancelled = false;
    const loadOrder = async () => {
      setOrder(null);
      setError('');
      setReportReason('');
      setReportSubmitted(false);
      setReportError('');
      setReportId(null);
      if (!id) {
        setLoading(false);
        return;
      }
      const orderId = Number(id);
      if (!Number.isSafeInteger(orderId) || orderId <= 0) {
        setLoading(false);
        setError('无效的订单编号');
        return;
      }
      try {
        setLoading(true);
        const res = await orderApi.getDetail(orderId);
        if (cancelled) return;
        if (res.success && res.data) {
          setOrder(res.data);
        } else {
          setError(res.message || '加载订单详情失败');
        }
      } catch (caughtError) {
        if (cancelled) return;
        console.error('加载订单详情失败', caughtError);
        setError('加载订单详情失败，请稍后重试');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadOrder();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleContact = async () => {
    if (!order?.id) {
      notify.error('订单信息不完整，暂时无法发起聊天');
      return;
    }
    try {
      const res = await orderInteractionsApi.startChat(order.id);
      if (res.success && res.data?.id) {
        navigate(`/chat?sessionId=${res.data.id}`);
      } else {
        notify.error(res.message || '发起聊天失败，请稍后重试');
      }
    } catch (caughtError) {
      console.error('发起聊天失败', caughtError);
      notify.error('发起聊天失败，请稍后重试');
    }
  };

  const refreshOrderRelatedData = () => {
    void appQueryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
    void appQueryClient.invalidateQueries({ queryKey: queryKeys.products.all });
    void appQueryClient.invalidateQueries({ queryKey: queryKeys.favorites.all });
  };

  const handleShip = async () => {
    if (!order) return;
    try {
      setShipLoading(true);
      const res = await orderApi.ship(order.id);
      if (res.success && res.data) {
        setOrder((prev) => (prev ? { ...prev, ...res.data } : null));
        refreshOrderRelatedData();
        notify.success('已标记为发货/交接中');
      } else {
        notify.error(res.message || '发货失败');
      }
    } catch (caughtError) {
      console.error('发货失败', caughtError);
      notify.error('发货失败，请稍后重试');
    } finally {
      setShipLoading(false);
    }
  };

  const handleConfirmReceipt = async () => {
    if (!order) return;
    try {
      setConfirmLoading(true);
      const res = await orderApi.complete(order.id);
      if (res.success && res.data) {
        setOrder((prev) => (prev ? { ...prev, ...res.data } : null));
        refreshOrderRelatedData();
        notify.success('已确认收货，交易完成');
      } else {
        notify.error(res.message || '确认收货失败');
      }
    } catch (caughtError) {
      console.error('确认收货失败', caughtError);
      notify.error('确认收货失败，请稍后重试');
    } finally {
      setConfirmLoading(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!order) return;
    try {
      setCancelLoading(true);
      const res = await orderApi.cancel(order.id);
      if (res.success) {
        setOrder((prev) => (prev ? { ...prev, status: 'CANCELLED' as OrderStatus } : null));
        refreshOrderRelatedData();
        setShowCancelModal(false);
        notify.info('订单已取消');
      } else {
        notify.error(res.message || '取消订单失败');
      }
    } catch (caughtError) {
      console.error('取消订单失败', caughtError);
      notify.error('取消订单失败，请稍后重试');
    } finally {
      setCancelLoading(false);
    }
  };

  const handleSubmitReport = async () => {
    const reason = reportReason.trim();
    if (!order || !reason || reason.length > 1000 || reportLoading) return;
    setReportLoading(true);
    setReportError('');
    try {
      const res = await orderInteractionsApi.report(order.id, reason);
      if (!res.success || !res.data) {
        setReportError(res.message || '提交反馈失败，请稍后重试');
        return;
      }
      setReportId(res.data.id);
      setReportSubmitted(true);
    } catch (caughtError) {
      console.error('提交订单反馈失败', caughtError);
      setReportError('提交反馈失败，请稍后重试');
    } finally {
      setReportLoading(false);
    }
  };

  const currentUser = useMemo(() => getCurrentUser() as { id?: number | string } | null, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-line border-t-accent-500 rounded-full animate-spin" />
          <p className="text-ink-muted text-sm">加载订单详情...</p>
        </div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center px-4">
        <div className="bg-surface border border-line rounded-3xl p-8 text-center max-w-md w-full shadow-card">
          <div className="w-14 h-14 bg-rose-50 rounded-2xl flex items-center justify-center mx-auto mb-4 text-rose-600">
            <AlertCircle size={28} />
          </div>
          <h2 className="text-lg font-bold text-ink mb-2">无法加载订单</h2>
          <p className="text-ink-secondary text-sm mb-6">{error || '找不到该订单信息'}</p>
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="px-6 py-2.5 bg-ink text-white rounded-full text-sm font-medium hover:bg-slate-800 transition-colors"
          >
            返回上一页
          </button>
        </div>
      </div>
    );
  }

  const statusCfg = getStatusConfig(order.status);
  const StatusIcon = statusCfg.icon;
  const isBuyer = currentUser && String(currentUser.id) === String(order.buyerId);

  const partner = isBuyer ? order.seller : order.buyer;
  const partnerName = getUserDisplayName(partner, isBuyer ? '卖家' : '买家');
  const partnerRole = isBuyer ? '卖家' : '买家';
  const partnerId = isBuyer ? order.sellerId : order.buyerId;
  const avatar =
    getUserAvatarUrl(
      partner,
      `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
        String(partnerId || partnerName),
      )}`,
    ) || '';

  const productImage =
    order.product?.images?.[0]?.url || order.productImage || PRODUCT_IMAGE_FALLBACK;

  const steps = ['已下单', '交易中', '已完成'];

  return (
    <div className="min-h-screen bg-canvas pb-20">
      <Navbar />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-28">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mb-6 inline-flex items-center gap-2 text-sm text-ink-secondary hover:text-ink transition-colors group"
        >
          <span className="w-8 h-8 rounded-full bg-surface border border-line flex items-center justify-center group-hover:border-ink transition-colors">
            <ChevronLeft size={16} />
          </span>
          <span className="font-medium">返回列表</span>
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7">
          {/* Left Main Column */}
          <div className="lg:col-span-8 space-y-6">
            {/* Status Timeline Card */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-surface border border-line rounded-[1.75rem] p-5 sm:p-7 shadow-card"
            >
              <div className="flex items-center justify-between gap-4 mb-6">
                <div className="flex items-start gap-4 min-w-0 flex-1">
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${statusCfg.iconBg}`}
                  >
                    <StatusIcon size={24} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h1 className="text-2xl font-bold text-ink tracking-tight">
                        {statusCfg.label}
                      </h1>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${statusCfg.badgeClass}`}
                      >
                        订单 #{order.id}
                      </span>
                    </div>
                    <p className="text-sm text-ink-secondary mt-1">{statusCfg.desc}</p>
                  </div>
                </div>
                {statusAnimationData && (
                  <div className="hidden sm:block w-36 h-28 shrink-0 -my-2 pointer-events-none">
                    <LazyLottie
                      animationData={statusAnimationData}
                      loop={true}
                      className="w-full h-full"
                    />
                  </div>
                )}
              </div>

              {order.status !== 'CANCELLED' && (
                <div className="pt-5 border-t border-line">
                  <div className="flex items-center">
                    {[1, 2, 3].map((step) => {
                      const active = statusCfg.progress >= step;
                      return (
                        <React.Fragment key={step}>
                          <div className="flex flex-col items-center gap-1.5 shrink-0">
                            <div
                              className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold tabular-nums transition-colors ${
                                active
                                  ? 'bg-accent-500 text-white'
                                  : 'bg-canvas text-ink-muted border border-line'
                              }`}
                            >
                              {step}
                            </div>
                            <span
                              className={`text-xs font-medium ${active ? 'text-ink' : 'text-ink-muted'}`}
                            >
                              {steps[step - 1]}
                            </span>
                          </div>
                          {step < 3 && (
                            <div
                              className={`h-0.5 flex-1 mx-3 -mt-5 rounded-full transition-colors ${
                                statusCfg.progress > step ? 'bg-accent-500' : 'bg-line'
                              }`}
                            />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              )}
            </motion.div>

            {/* Product & Order Meta */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.06 }}
              className="bg-surface rounded-[1.75rem] border border-line shadow-card overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-line flex items-center gap-2 text-ink font-bold text-sm">
                <Package size={17} className="text-accent-500" />
                <h2>商品与订单信息</h2>
              </div>

              <div className="p-6">
                <div className="flex gap-4 sm:gap-5 mb-6 pb-6 border-b border-line border-dashed">
                  <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-sand overflow-hidden border border-line shrink-0">
                    <img
                      src={productImage}
                      alt={order.product?.title || '商品'}
                      onError={handleProductImageError}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 flex flex-col min-w-0">
                    <h3 className="text-base sm:text-lg font-bold text-ink mb-2 line-clamp-2">
                      {order.product?.title || order.productTitle || '商品'}
                    </h3>
                    <span className="inline-flex w-fit items-center px-2.5 py-0.5 rounded-full bg-canvas text-ink-secondary text-xs font-medium border border-line">
                      校园二手交易
                    </span>
                    <div className="mt-auto pt-3 flex items-baseline justify-between">
                      <span className="text-2xl font-bold text-accent-600 tabular-nums">
                        ¥{order.priceSnapshot}
                      </span>
                      <span className="text-ink-muted text-xs font-medium tabular-nums">× 1</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-3.5">
                  <InfoRow label="订单编号" value={String(order.id)} copyable />
                  <InfoRow
                    label="创建时间"
                    value={new Date(order.createdAt).toLocaleString('zh-CN')}
                  />
                  <InfoRow label="交易地点" value={order.meetLocation || '校内线下交易'} />
                  <InfoRow label="联系人" value={order.contactName || '未填写'} />
                  <InfoRow label="联系电话" value={order.contactPhone || '未填写'} />
                  {order.remark && (
                    <InfoRow label="交易备注" value={formatOrderRemark(order.remark)} />
                  )}
                  <InfoRow label="当前状态" value={statusCfg.label} />
                </div>
              </div>
            </motion.div>
          </div>

          {/* Right Sidebar */}
          <div className="lg:col-span-4 space-y-6">
            {/* Partner Card */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="bg-surface rounded-[1.75rem] border border-line shadow-card p-5 sm:p-6 text-center"
            >
              <button
                type="button"
                onClick={() => navigate(`/user/${partnerId}`)}
                className="w-18 h-18 mx-auto rounded-full overflow-hidden border-2 border-line hover:border-ink transition-colors mb-3 block"
              >
                <img
                  src={avatar}
                  alt={partnerName}
                  onError={handleAvatarError}
                  className="w-16 h-16 object-cover bg-sand"
                />
              </button>
              <button
                type="button"
                onClick={() => navigate(`/user/${partnerId}`)}
                className="text-base font-bold text-ink hover:text-accent-600 transition-colors"
              >
                {partnerName}
              </button>
              <p className="text-xs text-ink-muted mt-0.5 mb-5">{partnerRole}</p>

              <button
                type="button"
                onClick={() => void handleContact()}
                className="w-full flex items-center justify-center gap-2 py-3 bg-ink hover:bg-slate-800 text-white rounded-full text-sm font-semibold transition-all active:scale-[0.98]"
              >
                <MessageCircle size={16} />
                联系对方
              </button>
            </motion.div>

            {/* Order Actions */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.14 }}
              className="bg-surface rounded-[1.75rem] border border-line shadow-card p-5 sm:p-6 sticky top-24"
            >
              <h3 className="font-bold text-sm text-ink mb-4 pb-3 border-b border-line">
                订单操作
              </h3>

              <div className="space-y-2.5">
                {isBuyer && order.status === 'SHIPPED' && (
                  <button
                    type="button"
                    onClick={() => void handleConfirmReceipt()}
                    disabled={confirmLoading}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-full text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {confirmLoading ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <CheckCircle size={16} />
                    )}
                    确认收货
                  </button>
                )}

                {!isBuyer && order.status === 'PENDING' && (
                  <button
                    type="button"
                    onClick={() => void handleShip()}
                    disabled={shipLoading}
                    className="w-full py-3 bg-accent-500 hover:bg-accent-600 text-white rounded-full text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {shipLoading ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Truck size={16} />
                    )}
                    确认发货 / 交付
                  </button>
                )}

                {(order.status === 'PENDING' || order.status === 'SHIPPED') && (
                  <button
                    type="button"
                    onClick={() => setShowCancelModal(true)}
                    disabled={cancelLoading}
                    className="w-full py-3 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200/70 rounded-full text-sm font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {cancelLoading ? (
                      <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <XCircle size={16} />
                    )}
                    取消订单
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setReportReason('');
                    setReportSubmitted(false);
                    setReportError('');
                    setReportId(null);
                    setShowReportModal(true);
                  }}
                  className="w-full py-3 bg-canvas hover:bg-sand text-ink-secondary hover:text-ink border border-line rounded-full text-sm font-medium transition-colors flex items-center justify-center gap-2"
                >
                  <AlertCircle size={16} />
                  举报 / 投诉
                </button>
              </div>

              <p className="mt-6 pt-5 border-t border-line text-xs text-ink-muted leading-relaxed text-center">
                如遇交易纠纷，请保留站内聊天记录并联系校园平台管理员介入处理。
              </p>
            </motion.div>
          </div>
        </div>
      </main>

      {/* Report Modal */}
      <AnimatePresence>
        {showReportModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 backdrop-blur-sm px-3 py-4 overflow-y-auto"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 16 }}
              className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto bg-surface border border-line rounded-[1.75rem] shadow-modal p-5 sm:p-7"
            >
              <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <AlertCircle size={24} />
              </div>
              <h3 className="text-lg font-bold text-ink text-center mb-1">订单异常反馈</h3>
              <p className="text-ink-muted text-xs text-center mb-5">
                订单编号 <span className="font-mono text-ink">{order.orderNo || order.id}</span>
              </p>

              {reportSubmitted ? (
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200/80 p-4 text-xs text-emerald-800 leading-relaxed text-center mb-6 break-words">
                  反馈记录已保存{reportId ? `（编号 #${reportId}）` : ''}
                  ，建议先通过站内聊天保留沟通凭证，并联系校园平台管理员介入。
                </div>
              ) : (
                <textarea
                  rows={4}
                  value={reportReason}
                  onChange={(event) => setReportReason(event.target.value)}
                  placeholder="请简要说明遇到的问题（如商品与描述不符、爽约、疑似欺诈等）..."
                  className="um-input p-3.5 resize-none mb-5 max-h-48 overflow-y-auto"
                />
              )}

              {reportError && <p className="text-xs text-rose-600 mb-4">{reportError}</p>}

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowReportModal(false)}
                  className="flex-1 py-2.5 bg-sand hover:bg-slate-200/80 text-ink rounded-full text-sm font-medium transition-colors"
                >
                  {reportSubmitted ? '关闭' : '取消'}
                </button>
                {!reportSubmitted && (
                  <button
                    type="button"
                    disabled={
                      !reportReason.trim() || reportReason.trim().length > 1000 || reportLoading
                    }
                    onClick={() => void handleSubmitReport()}
                    className="flex-1 py-2.5 bg-ink hover:bg-slate-800 text-white rounded-full text-sm font-semibold transition-colors disabled:opacity-50"
                  >
                    {reportLoading ? '提交中...' : '提交反馈'}
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Cancel Modal */}
      <AnimatePresence>
        {showCancelModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 backdrop-blur-sm px-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 16 }}
              className="w-full max-w-sm bg-surface border border-line rounded-3xl shadow-modal p-6 sm:p-7 text-center"
            >
              <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <AlertCircle size={24} />
              </div>
              <h3 className="text-lg font-bold text-ink mb-2">确定要取消订单吗？</h3>
              <p className="text-ink-secondary text-sm leading-relaxed mb-6">
                取消后订单将无法恢复，如对方已准备交接，请先通过聊天沟通协商。
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowCancelModal(false)}
                  className="flex-1 py-2.5 bg-sand hover:bg-slate-200/80 text-ink rounded-full text-sm font-medium transition-colors"
                >
                  暂不取消
                </button>
                <button
                  type="button"
                  onClick={() => void handleCancelOrder()}
                  disabled={cancelLoading}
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

interface InfoRowProps {
  label: string;
  value: string;
  copyable?: boolean;
}

const InfoRow: React.FC<InfoRowProps> = ({ label, value, copyable }) => (
  <div className="flex justify-between items-center text-sm group">
    <span className="text-ink-muted">{label}</span>
    <div className="flex items-center gap-2 text-ink font-medium">
      <span className="font-mono text-xs sm:text-sm tabular-nums">{value}</span>
      {copyable && (
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(value);
            notify.success('订单编号已复制');
          }}
          className="p-1.5 rounded-full hover:bg-sand text-ink-muted hover:text-ink transition-colors"
          title="复制"
        >
          <Copy size={13} />
        </button>
      )}
    </div>
  </div>
);

export default OrderDetail;
