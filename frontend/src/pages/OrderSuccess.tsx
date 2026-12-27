import React, { useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import { CheckCircle2, MessageCircle, ArrowRight } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { orderApi } from '../api';
import { orderInteractionsApi } from '../api/orderInteractions';
import { notify } from '../lib/notify';
import type { OrderWithDetails } from '@unimart/shared';

const OrderSuccess: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [order, setOrder] = useState<OrderWithDetails | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  const searchParams = new URLSearchParams(location.search);
  const orderId = searchParams.get('orderId');

  useEffect(() => {
    let cancelled = false;
    const loadOrder = async () => {
      setOrder(null);
      setError('');
      if (!orderId) {
        setLoading(false);
        return;
      }
      const parsedOrderId = Number(orderId);
      if (!Number.isSafeInteger(parsedOrderId) || parsedOrderId <= 0) {
        setLoading(false);
        setError('无效的订单编号');
        return;
      }
      try {
        setLoading(true);
        const res = await orderApi.getDetail(parsedOrderId);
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
  }, [orderId]);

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
    <div className="min-h-screen bg-canvas editorial-grid flex flex-col">
      <Navbar />

      <main className="flex-1 pt-28 pb-20 px-4 sm:px-6 flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-lg bg-surface border border-line rounded-3xl shadow-card p-8 sm:p-10 text-center"
        >
          <motion.div
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 20 }}
            className="w-16 h-16 bg-emerald-50 border border-emerald-200/80 rounded-2xl flex items-center justify-center text-emerald-600 mx-auto mb-6"
          >
            <CheckCircle2 size={32} />
          </motion.div>

          <h1 className="text-2xl sm:text-3xl font-bold text-ink tracking-tight mb-2">下单成功</h1>

          <p className="text-ink-secondary text-sm leading-relaxed mb-7 max-w-sm mx-auto">
            请尽快联系卖家约定校园内的交接时间与地点，线下验货确认无误后再付款。
          </p>

          {orderId && (
            <div className="w-full mb-7">
              {loading && <div className="text-xs text-ink-muted py-3">正在加载订单信息...</div>}
              {!loading && error && <div className="text-xs text-rose-600 py-3">{error}</div>}
              {!loading && !error && order && (
                <div className="w-full text-left bg-canvas rounded-2xl border border-line px-5 py-4 text-sm space-y-2.5">
                  <div className="flex justify-between items-center">
                    <span className="text-ink-muted text-xs">订单号</span>
                    <span className="font-mono text-xs font-medium text-ink">#{order.id}</span>
                  </div>
                  <div className="flex justify-between items-center gap-4">
                    <span className="text-ink-muted text-xs shrink-0">商品</span>
                    <span className="font-medium text-ink line-clamp-1 text-right">
                      {order.product?.title || order.productTitle || '商品'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-2 border-t border-line">
                    <span className="text-ink-muted text-xs">金额</span>
                    <span className="font-bold text-base text-accent-600 tabular-nums">
                      ¥{order.priceSnapshot}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="w-full space-y-3">
            <button
              type="button"
              onClick={() => void handleContactSeller()}
              className="w-full py-3.5 bg-accent-500 hover:bg-accent-600 text-white rounded-full text-sm font-semibold shadow-sm transition-all active:scale-[0.98] flex items-center justify-center gap-2"
            >
              <MessageCircle size={17} />
              联系卖家
            </button>

            <Link
              to={orderId ? `/order/${orderId}` : '/my-orders'}
              className="w-full py-3.5 bg-canvas hover:bg-sand text-ink rounded-full text-sm font-medium border border-line transition-colors flex items-center justify-center gap-2"
            >
              查看订单详情
              <ArrowRight size={16} />
            </Link>
          </div>
        </motion.div>
      </main>
    </div>
  );
};

export default OrderSuccess;
