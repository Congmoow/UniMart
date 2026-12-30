import { routeId } from '../lib/route-id';
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams, useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { getOrderStatusLabel } from '../lib/order-status';
import { Modal, Notice } from '../components/Surface';
import OrderDecision, { type OrderAction } from '../components/OrderDecision';
import pendingArtwork from '../assets/campus/pending.webp';
import handoffArtwork from '../assets/campus/handoff.webp';
import completedArtwork from '../assets/campus/completed.webp';
import {
  ChevronRight,
  ArrowLeft,
  Package,
  Clock,
  MessageCircle,
  CheckCircle,
  Handshake,
  Copy,
  AlertCircle,
} from 'lucide-react';
import { orderApi } from '../api';
import { orderInteractionsApi } from '../api/orderInteractions';
import { getCurrentUser } from '../lib/auth';
import { notify } from '../lib/notify';

import type { OrderStatus, OrderWithDetails } from '@unimart/shared';
import { getDisplayAvatar, getUserDisplayName } from '../lib/user-display';
import {
  handleAvatarError,
  handleProductImageError,
  PRODUCT_IMAGE_FALLBACK,
} from '../lib/image-fallback';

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
  desc: string;
  badgeClass: string;
  iconBg: string;
  icon: React.ElementType;
  artwork?: string;
  progress: number;
}

const getStatusConfig = (status: OrderStatus | string): StatusConfig => {
  switch (status) {
    case 'PENDING':
      return {
        artwork: pendingArtwork,
        desc: '等待双方确认线下交接时间与地点，请保持沟通。',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
        iconBg: 'bg-amber-100 text-amber-700',
        icon: Clock,
        progress: 1,
      };
    case 'SHIPPED':
      return {
        artwork: handoffArtwork,
        desc: '卖家已备妥商品或发货，等待买家验货并确认收货。',
        badgeClass: 'bg-campus-50 text-campus-700 border-campus-100',
        iconBg: 'bg-campus-100 text-campus-700',
        icon: Handshake,
        progress: 2,
      };
    case 'COMPLETED':
      return {
        artwork: completedArtwork,
        desc: '本次交易已顺利完成，感谢使用 UniMart。',
        badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200/80',
        iconBg: 'bg-emerald-100 text-emerald-700',
        icon: CheckCircle,
        progress: 3,
      };
    case 'CANCELLED':
      return {
        desc: '该订单已取消，如需购买请重新下单。',
        badgeClass: 'bg-sand text-ink-secondary border-line',
        iconBg: 'bg-sand text-ink-muted',
        icon: Package,
        progress: 0,
      };
    default:
      return {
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
  const [decision, setDecision] = useState<OrderAction | null>(null);
  const [tick, setTick] = useState(0);
  const location = useLocation();
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  const [reportReason, setReportReason] = useState<string>('');
  const [reportSubmitted, setReportSubmitted] = useState<boolean>(false);
  const [reportLoading, setReportLoading] = useState<boolean>(false);
  const [reportError, setReportError] = useState<string>('');
  const [reportId, setReportId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadOrder = async () => {
      setOrder(null);
      setDecision(null);
      setShowReportModal(false);
      setError('');
      setReportReason('');
      setReportSubmitted(false);
      setReportError('');
      setReportId(null);
      if (!id) {
        setLoading(false);
        return;
      }
      const orderId = routeId(id);
      if (!orderId) {
        setLoading(false);
        setError('无效的订单编号');
        return;
      }
      try {
        setLoading(true);
        const res = await orderApi.getDetail(orderId);
        if (cancelled) return;
        if (res.success && res.data?.id === orderId) {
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
  }, [id, tick]);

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

  const role = String(currentUser?.id) === String(order?.buyerId) ? 'buyer' : 'seller';
  const buyer = role === 'buyer';
  const partner = buyer ? order?.seller : order?.buyer;
  const partnerId = buyer ? order?.sellerId : order?.buyerId;
  const config = getStatusConfig(order?.status ?? '');
  const Icon = config.icon;
  const number = order?.orderNo || String(order?.id ?? '');
  const next =
    order?.status === 'PENDING' && !buyer
      ? 'ship'
      : order?.status === 'SHIPPED' && buyer
        ? 'complete'
        : null;
  const contactName = getUserDisplayName(partner, buyer ? '卖家' : '买家');
  const active = order && ['PENDING', 'SHIPPED'].includes(order.status);
  return (
    <div className="um-shell">
      <Navbar />
      <main className="page-width page-main narrow">
        <button
          type="button"
          className="backlink"
          onClick={() => (location.state?.fromList ? navigate(-1) : navigate('/my-orders'))}
        >
          <ArrowLeft size={16} />
          返回列表
        </button>
        {loading ? (
          <Notice title="加载订单详情…" busy />
        ) : !order || error ? (
          <Notice
            title="无法查看订单"
            error
            retry={routeId(id) ? () => setTick((v) => v + 1) : undefined}
          >
            {error || '订单信息不完整。'}
          </Notice>
        ) : (
          <>
            <section className="paper order-progress">
              <div>
                <div className="flex items-center gap-3">
                  <span
                    className={`flex size-11 items-center justify-center rounded-xl ${config.iconBg}`}
                  >
                    <Icon size={23} />
                  </span>
                  <h1 className="um-title">{getOrderStatusLabel(order.status)}</h1>
                </div>
                <p>
                  {next === 'ship'
                    ? '约好交接时间和地点后，备妥商品并通知买家。'
                    : next === 'complete'
                      ? '已备妥或发出。请先当面验货，再付款并确认收货。'
                      : config.desc}
                </p>
              </div>
              {config.artwork && <img className="stage-art" src={config.artwork} alt="" />}
              {config.progress > 0 && (
                <ol aria-label="交易进度">
                  {['PENDING', 'SHIPPED', 'COMPLETED'].map((status, i) => (
                    <li
                      key={status}
                      aria-current={i + 1 === config.progress ? 'step' : undefined}
                      className={i < config.progress ? 'current' : ''}
                    >
                      <span>{i + 1}</span>
                      {getOrderStatusLabel(status)}
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <div className="checkout-layout order-body">
              <section className="paper sheet-pad">
                <h2 className="um-subtitle mb-4">订单信息</h2>
                <Link className="purchase-line" to={'/product/' + order.productId}>
                  <img
                    alt=""
                    src={
                      order.product?.images?.[0]?.url ||
                      order.productImage ||
                      PRODUCT_IMAGE_FALLBACK
                    }
                    onError={handleProductImageError}
                  />
                  <div>
                    <h3>{order.product?.title || order.productTitle || '商品'}</h3>
                    <span>数量 1</span>
                  </div>
                  <strong className="price">¥{order.priceSnapshot}</strong>
                </Link>
                <dl className="key-values">
                  <div>
                    <dt>订单编号</dt>
                    <dd>
                      {number}
                      <button
                        type="button"
                        className="ml-2 p-1 align-middle text-accent-600"
                        aria-label="复制订单编号"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(number);
                            notify.success('订单编号已复制');
                          } catch {
                            notify.info('请选中编号手动复制');
                          }
                        }}
                      >
                        <Copy size={16} />
                      </button>
                    </dd>
                  </div>
                  <div>
                    <dt>创建时间</dt>
                    <dd>{new Date(order.createdAt).toLocaleString('zh-CN')}</dd>
                  </div>
                  <div>
                    <dt>交易地点</dt>
                    <dd>{order.meetLocation || '校内线下交易'}</dd>
                  </div>
                  {order.meetTime && (
                    <div>
                      <dt>约定时间</dt>
                      <dd>{new Date(order.meetTime).toLocaleString('zh-CN')}</dd>
                    </div>
                  )}
                  <div>
                    <dt>联系人</dt>
                    <dd>{order.contactName || '未填写'}</dd>
                  </div>
                  <div>
                    <dt>联系电话</dt>
                    <dd>{order.contactPhone || '未填写'}</dd>
                  </div>
                  {order.remark && (
                    <div>
                      <dt>交易备注</dt>
                      <dd>{formatOrderRemark(order.remark)}</dd>
                    </div>
                  )}
                </dl>
                <button
                  className="text-action"
                  onClick={() => {
                    setReportError('');
                    setShowReportModal(true);
                  }}
                >
                  <AlertCircle size={16} />
                  举报 / 投诉
                </button>
              </section>
              <aside className="paper sheet-pad order-contact">
                <Link className="seller-line" to={'/user/' + partnerId}>
                  <img
                    alt={contactName}
                    src={getDisplayAvatar(partner, partnerId)}
                    onError={handleAvatarError}
                  />
                  <div className="min-w-0 flex-1">
                    <strong>{contactName}</strong>
                    <p>{buyer ? '卖家' : '买家'}</p>
                  </div>
                  <ChevronRight size={16} />
                </Link>
                <div className="flex flex-col gap-3">
                  <button
                    className={next ? 'action' : 'action primary'}
                    onClick={() => void handleContact()}
                  >
                    <MessageCircle size={18} />
                    联系对方
                  </button>
                  {next && (
                    <button className="action primary" onClick={() => setDecision(next)}>
                      {next === 'ship' ? '确认发货 / 交付' : '确认收货'}
                    </button>
                  )}
                  {active && (
                    <button className="action" onClick={() => setDecision('cancel')}>
                      取消订单
                    </button>
                  )}
                </div>
                <p className="field-note mt-4">
                  请在站内约定交接细节。遇到问题时，保留聊天记录并提交订单反馈。
                </p>
              </aside>
            </div>
            {decision && (
              <OrderDecision
                order={order}
                action={decision}
                onClose={() => setDecision(null)}
                onDone={(updated) => setOrder((prev) => (prev?.id === updated.id ? updated : prev))}
              />
            )}
            {showReportModal && (
              <Modal
                title="订单异常反馈"
                locked={reportLoading}
                onClose={() => setShowReportModal(false)}
                footer={
                  reportSubmitted ? (
                    <button className="action primary" onClick={() => setShowReportModal(false)}>
                      完成
                    </button>
                  ) : (
                    <>
                      <button
                        className="action"
                        disabled={reportLoading}
                        onClick={() => setShowReportModal(false)}
                      >
                        取消
                      </button>
                      <button
                        className="action primary"
                        disabled={!reportReason.trim() || reportLoading}
                        onClick={() => void handleSubmitReport()}
                      >
                        {reportLoading ? '提交中…' : '提交反馈'}
                      </button>
                    </>
                  )
                }
              >
                <p className="mb-4 break-all text-sm text-ink-muted">订单编号 {number}</p>
                {reportSubmitted ? (
                  <div role="status" className="hint">
                    <CheckCircle size={19} />
                    反馈记录已保存{reportId ? `（编号 #${reportId}）` : ''}
                  </div>
                ) : (
                  <>
                    <label>
                      <span className="field-label">问题描述</span>
                      <textarea
                        maxLength={1000}
                        rows={5}
                        className="um-input"
                        placeholder="请简要说明遇到的问题，如物品与描述不符、爽约等"
                        value={reportReason}
                        onChange={(e) => {
                          setReportReason(e.target.value);
                          setReportError('');
                        }}
                      />
                    </label>
                    <p className="field-note text-right">{reportReason.length} / 1000</p>
                    {reportError && (
                      <p role="alert" className="hint error mt-3">
                        {reportError}
                      </p>
                    )}
                  </>
                )}
              </Modal>
            )}
          </>
        )}
      </main>
    </div>
  );
};
export default OrderDetail;
