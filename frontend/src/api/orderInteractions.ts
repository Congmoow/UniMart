import request from './axios';
import type {
  ApiResponse,
  ChatSessionWithDetails,
  OrderReport,
  OrderReportList,
} from '@unimart/shared';

/** 订单相关的精确会话与反馈接口，避免把商品 ID 当成聊天会话归属。 */
export const orderInteractionsApi = {
  startChat: (orderId: number): Promise<ApiResponse<ChatSessionWithDetails>> =>
    request.post(`/orders/${orderId}/chat`),

  getSession: (sessionId: number): Promise<ApiResponse<ChatSessionWithDetails>> =>
    request.get(`/chat/sessions/${sessionId}`),

  report: (orderId: number, reason: string): Promise<ApiResponse<OrderReport>> =>
    request.post(`/orders/${orderId}/reports`, { reason: reason.trim() }),

  listReports: (
    params: { page?: number; pageSize?: number; keyword?: string } = {},
  ): Promise<ApiResponse<OrderReportList>> => request.get('/admin/order-reports', { params }),
};
