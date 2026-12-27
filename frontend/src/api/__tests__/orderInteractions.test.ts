import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from '../axios';
import { orderInteractionsApi } from '../orderInteractions';

vi.mock('../axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

describe('orderInteractionsApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('starts chat by order identity', async () => {
    (request.post as any).mockResolvedValue({ success: true, data: { id: 11 } });
    await orderInteractionsApi.startChat(9);
    expect(request.post).toHaveBeenCalledWith('/orders/9/chat');
  });

  it('reports a trimmed reason and reads paged reports', async () => {
    (request.post as any).mockResolvedValue({ success: true, data: { id: 3 } });
    (request.get as any).mockResolvedValue({ success: true, data: { reports: [] } });
    await orderInteractionsApi.report(9, '  商品与描述不符  ');
    await orderInteractionsApi.listReports({ page: 2, pageSize: 20, keyword: 'ORD-9' });
    expect(request.post).toHaveBeenCalledWith('/orders/9/reports', { reason: '商品与描述不符' });
    expect(request.get).toHaveBeenCalledWith('/admin/order-reports', {
      params: { page: 2, pageSize: 20, keyword: 'ORD-9' },
    });
  });
});
