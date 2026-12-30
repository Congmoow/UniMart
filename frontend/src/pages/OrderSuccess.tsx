import { routeId } from '../lib/route-id';
import React, { useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import { ShieldCheck, MessageCircle, ArrowRight } from 'lucide-react';
import { Notice } from '../components/Surface';
import handoff from '../assets/campus/order.webp';
import { getOrderStatusLabel } from '../lib/order-status';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { orderApi } from '../api';
import { orderInteractionsApi } from '../api/orderInteractions';
import { notify } from '../lib/notify';
import type { OrderWithDetails } from '@unimart/shared';

const OrderSuccess: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [order, setOrder] = useState<OrderWithDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string>('');

  const searchParams = new URLSearchParams(location.search);
  const orderId = searchParams.get('orderId');

  useEffect(() => {
    let cancelled = false;
    const loadOrder = async () => {
      setOrder(null);
      setError('');
      if (!orderId) {
        setError('缺少订单编号');
        setLoading(false);
        return;
      }
      const parsedOrderId = routeId(orderId);
      if (!parsedOrderId) {
        setLoading(false);
        setError('无效的订单编号');
        return;
      }
      try {
        setLoading(true);
        const res = await orderApi.getDetail(parsedOrderId);
        if (cancelled) return;
        if (res.success && res.data?.id === parsedOrderId) {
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
  }, [orderId, tick]);

  const handleContactSeller = async () => {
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

  return (
    <div className="um-shell">
      <Navbar />
      <main className="page-width page-main flex flex-1 items-center justify-center">
        <section className="paper success-receipt">
          {loading ? (
            <Notice busy title="正在核对订单" />
          ) : error || !order ? (
            <Notice
              title="暂时无法确认订单"
              error
              retry={routeId(orderId) ? () => setTick(tick + 1) : undefined}
              action={
                <Link className="action primary" to="/my-orders">
                  核对我的订单
                </Link>
              }
            >
              {error}。请先核对订单记录，避免重复下单。
            </Notice>
          ) : (
            <>
              <img src={handoff} alt="" className="mx-auto mb-5 w-64 max-w-full" />
              <h1 className="um-title">
                {['CANCELLED', 'COMPLETED'].includes(order.status)
                  ? '订单' + getOrderStatusLabel(order.status)
                  : '下单成功'}
              </h1>
              <p className="mt-2 text-ink-muted">
                {order.status === 'PENDING'
                  ? '联系卖家，约好交接时间和地点。'
                  : '当前状态 · ' + getOrderStatusLabel(order.status)}
              </p>
              <dl className="key-values">
                <div>
                  <dt>订单号</dt>
                  <dd>{order.orderNo || order.id}</dd>
                </div>
                <div>
                  <dt>商品</dt>
                  <dd>{order.productTitle || order.product?.title || '校园闲置'}</dd>
                </div>
                <div>
                  <dt>订单金额</dt>
                  <dd className="price">¥{order.priceSnapshot}</dd>
                </div>
              </dl>
              {!['CANCELLED', 'COMPLETED'].includes(order.status) && (
                <p className="hint mb-5">
                  <ShieldCheck size={18} />
                  本单为线下交易，验货前请勿转账。
                </p>
              )}
              <div className="flex flex-wrap gap-3 justify-center">
                <button className="action primary" onClick={handleContactSeller}>
                  <MessageCircle size={17} />
                  联系卖家
                </button>
                <Link className="action" to={'/order/' + order.id}>
                  查看订单详情
                  <ArrowRight size={16} />
                </Link>
              </div>
              <Link to="/market" className="text-action mt-5">
                继续逛集市
              </Link>
            </>
          )}
        </section>
      </main>
    </div>
  );
};
export default OrderSuccess;
