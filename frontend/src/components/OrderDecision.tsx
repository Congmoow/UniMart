import { useState } from 'react';
import { CheckCircle2, MapPin } from 'lucide-react';
import type { OrderWithDetails } from '@unimart/shared';
import { orderApi } from '../api';
import { appQueryClient, queryKeys } from '../lib/queryClient';
import { notify } from '../lib/notify';
import { Modal } from './Surface';
import { handleProductImageError, PRODUCT_IMAGE_FALLBACK } from '../lib/image-fallback';

const actions = {
  complete: {
    label: '确认收货',
    title: '确认已经收到商品？',
    note: '请确认已验货、收到商品并完成线下付款。确认后订单将结束。',
    success: '已确认收货，交易完成',
  },
  ship: {
    label: '确认发货 / 交付',
    title: '商品已备妥或发出？',
    note: '请先和买家确认交接安排。提交后将等待买家确认收货。',
    success: '已通知买家确认收货',
  },
  cancel: {
    label: '取消订单',
    title: '确定取消这笔订单？',
    note: '取消后商品可能重新上架。已线下付款时，请先与对方核对退款。',
    success: '订单已取消',
  },
};
export type OrderAction = keyof typeof actions;
export default function OrderDecision({
  order,
  action,
  onClose,
  onDone,
}: {
  order: OrderWithDetails;
  action: OrderAction;
  onClose: () => void;
  onDone?: (order: OrderWithDetails) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const meta = actions[action];
  const submit = async () => {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      const res = await orderApi[action](order.id);
      if (!res.success) throw Error(res.message);
      for (const queryKey of [
        queryKeys.orders.all,
        queryKeys.products.all,
        queryKeys.favorites.all,
      ])
        void appQueryClient.invalidateQueries({ queryKey });
      const status = { complete: 'COMPLETED', ship: 'SHIPPED', cancel: 'CANCELLED' }[action];
      onDone?.({ ...order, ...res.data, status: res.data?.status || status });
      onClose();
      notify.success(meta.success);
    } catch {
      setError('未能更新订单，请核对当前状态后重试。');
    } finally {
      setPending(false);
    }
  };
  return (
    <Modal
      title={meta.title}
      onClose={onClose}
      locked={pending}
      footer={
        <>
          <button className="action" disabled={pending} onClick={onClose}>
            再想想
          </button>
          <button
            className={action === 'cancel' ? 'action destructive' : 'action primary'}
            disabled={pending}
            onClick={submit}
          >
            {pending ? '正在提交…' : meta.label}
          </button>
        </>
      }
    >
      <div className="purchase-line mb-5">
        <img
          alt=""
          src={order.productImage || order.product?.images?.[0]?.url || PRODUCT_IMAGE_FALLBACK}
          onError={handleProductImageError}
        />
        <div>
          <h3>{order.productTitle || order.product?.title || '商品'}</h3>
          <span>
            <MapPin size={14} />
            {order.meetLocation || '待商定'}
          </span>
          <b className="price">¥{order.priceSnapshot}</b>
        </div>
      </div>
      <p className="hint warm">
        <CheckCircle2 size={18} />
        {meta.note}
      </p>
      {error && (
        <p role="alert" className="mt-3 text-rose-700 text-sm">
          {error}
        </p>
      )}
    </Modal>
  );
}
