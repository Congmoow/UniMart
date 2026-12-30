import type { OrderStatus } from '@unimart/shared';

// 订单列表、交接进度和后台使用相同的面交文案，接口仍传原始状态。
const labels: Record<OrderStatus, string> = {
  PENDING: '待交接',
  SHIPPED: '待确认',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
};

export function getOrderStatusLabel(status: string): string {
  return Object.prototype.hasOwnProperty.call(labels, status)
    ? labels[status as OrderStatus]
    : status;
}
