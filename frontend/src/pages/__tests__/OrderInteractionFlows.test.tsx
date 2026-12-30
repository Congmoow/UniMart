import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Chat from '../Chat';
import OrderDetail from '../OrderDetail';
import OrderSuccess from '../OrderSuccess';

const chatMocks = vi.hoisted(() => ({
  getList: vi.fn(),
  getMessages: vi.fn(),
  markAsRead: vi.fn(),
  sendMessage: vi.fn(),
  recallMessage: vi.fn(),
  issueWsTicket: vi.fn(),
  startChat: vi.fn(),
}));
const interactionMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  startChat: vi.fn(),
  report: vi.fn(),
  listReports: vi.fn(),
}));
const orderMocks = vi.hoisted(() => ({
  getDetail: vi.fn(),
  ship: vi.fn(),
  complete: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock('../../api', () => ({
  chatApi: chatMocks,
  fileApi: { uploadImage: vi.fn() },
  orderApi: orderMocks,
}));
vi.mock('../../api/orderInteractions', () => ({ orderInteractionsApi: interactionMocks }));
vi.mock('../../lib/auth', () => ({
  getCurrentUser: () => ({ id: 1, studentId: '20230001', avatar: null }),
}));
vi.mock('../../hooks/useChatSocket', () => ({
  useChatSocket: () => 'disconnected',
}));
vi.mock('../../components/Navbar', () => ({ default: () => <div>Navbar</div> }));
vi.mock('../../lib/notify', () => ({
  notify: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));
vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

const session = {
  id: 1,
  productId: 4,
  buyerId: 1,
  sellerId: 2,
  partnerId: 2,
  partnerName: '卖家',
  productTitle: '测试商品',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const secondSession = { ...session, id: 2, partnerId: 3, partnerName: '另一个同学' };

const message = (id: number) => ({
  id,
  sessionId: 1,
  senderId: 2,
  content: `消息 ${id}`,
  type: 'TEXT',
  isRead: true,
  isRecalled: false,
  createdAt: '2026-01-01T00:00:00.000Z',
});

const order = {
  id: 9,
  orderNo: 'ORD-9',
  productId: 4,
  buyerId: 1,
  sellerId: 2,
  priceSnapshot: 20,
  status: 'PENDING',
  meetLocation: '北门',
  contactName: '买家',
  contactPhone: '13800000000',
  remark: 'tradeMethod=pickup;paymentMethod=offline',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  buyer: { id: 1, studentId: '20230001' },
  seller: { id: 2, studentId: '20230002' },
  product: { id: 4, sellerId: 2, title: '测试商品', price: 20, images: [], seller: { id: 2 } },
};

const routeOrder = (id: number) => ({
  ...order,
  id,
  orderNo: `ORD-${id}`,
  product: { ...order.product, title: `商品-${id}` },
});

const SwitchOrder = () => {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate('/order/10')}>
      切换订单
    </button>
  );
};

describe('订单交互组件回归', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chatMocks.getList.mockResolvedValue({ success: true, data: [session] });
    chatMocks.markAsRead.mockResolvedValue({ success: true, data: null });
    interactionMocks.getSession.mockResolvedValue({ success: true, data: session });
    orderMocks.getDetail.mockResolvedValue({ success: true, data: order });
    interactionMocks.startChat.mockResolvedValue({ success: true, data: { id: 1 } });
  });

  it.each([
    ['PENDING', '待交接', 'pending'],
    ['SHIPPED', '待确认', 'handoff'],
    ['COMPLETED', '已完成', 'completed'],
    ['CANCELLED', '已取消', null],
  ])('订单 %s 的交接文案与插画相符', async (status, title, image) => {
    orderMocks.getDetail.mockResolvedValue({ success: true, data: { ...order, status } });
    const { container } = render(
      <MemoryRouter initialEntries={['/order/9']}>
        <Routes>
          <Route path="/order/:id" element={<OrderDetail />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { name: title });
    const artwork = container.querySelector('img[src*="/campus/"][alt=""]');
    if (image) {
      expect(artwork).toHaveAttribute('src', expect.stringContaining(image + '.webp'));
    } else {
      expect(artwork).toBeNull();
    }
  });

  it('keeps the scroll anchor when loading older messages', async () => {
    chatMocks.getMessages
      .mockResolvedValueOnce({
        success: true,
        data: Array.from({ length: 200 }, (_, index) => message(index + 1)),
      })
      .mockResolvedValueOnce({ success: true, data: [message(0)] });
    render(
      <MemoryRouter initialEntries={['/chat']}>
        <Routes>
          <Route path="/chat" element={<Chat />} />
        </Routes>
      </MemoryRouter>,
    );
    const container = await screen.findByTestId('chat-messages');
    let height = 12000;
    Object.defineProperty(container, 'scrollHeight', { configurable: true, get: () => height });
    container.scrollTop = 382;
    const olderButton = await screen.findByRole('button', { name: '加载更早消息' });
    fireEvent.click(olderButton);
    height = 20000;
    await waitFor(() => expect(container.scrollTop).toBe(8382));
  });

  it('does not select the first session for an explicitly invalid session id', async () => {
    render(
      <MemoryRouter initialEntries={['/chat?sessionId=']}>
        <Routes>
          <Route path="/chat" element={<Chat />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByText('消息会话');
    expect(screen.getByText('请选择左侧会话开始聊天')).toBeInTheDocument();
    expect(chatMocks.markAsRead).not.toHaveBeenCalled();
  });

  it('keeps the feedback text for retry after a failed report', async () => {
    interactionMocks.report
      .mockRejectedValueOnce(new Error('网络失败'))
      .mockResolvedValueOnce({ success: true, data: { id: 7, reason: '商品问题' } });
    render(
      <MemoryRouter initialEntries={['/order/9']}>
        <Routes>
          <Route path="/order/:id" element={<OrderDetail />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByText('测试商品');
    fireEvent.click(screen.getByRole('button', { name: '举报 / 投诉' }));
    const textarea = screen.getByPlaceholderText(/请简要说明/);
    fireEvent.change(textarea, { target: { value: '商品问题' } });
    fireEvent.click(screen.getByRole('button', { name: '提交反馈' }));
    await screen.findByText('提交反馈失败，请稍后重试');
    expect(textarea).toHaveValue('商品问题');
    fireEvent.click(screen.getByRole('button', { name: '提交反馈' }));
    await screen.findByText(/反馈记录已保存（编号 #7）/);
  });

  it('does not navigate to an empty chat route when the server omits a session id', async () => {
    interactionMocks.startChat.mockResolvedValue({ success: true, data: {} });
    render(
      <MemoryRouter initialEntries={['/order/9']}>
        <Routes>
          <Route path="/order/:id" element={<OrderDetail />} />
          <Route path="/chat" element={<div>Chat route</div>} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByText('测试商品');
    fireEvent.click(screen.getByRole('button', { name: '联系对方' }));
    await waitFor(() => expect(screen.queryByText('Chat route')).not.toBeInTheDocument());

    render(
      <MemoryRouter initialEntries={['/order-success?orderId=9']}>
        <Routes>
          <Route path="/order-success" element={<OrderSuccess />} />
          <Route path="/chat" element={<div>Chat route</div>} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByRole('button', { name: '联系卖家' });
    fireEvent.click(screen.getByRole('button', { name: '联系卖家' }));
    await waitFor(() => expect(screen.queryByText('Chat route')).not.toBeInTheDocument());
  });

  it('ignores a late order response after the route changes', async () => {
    let resolveFirst: ((value: unknown) => void) | undefined;
    let resolveSecond: ((value: unknown) => void) | undefined;
    orderMocks.getDetail
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );
    render(
      <MemoryRouter initialEntries={['/order/9']}>
        <Routes>
          <Route
            path="/order/:id"
            element={
              <>
                <OrderDetail />
                <SwitchOrder />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: '切换订单' }));
    resolveSecond?.({ success: true, data: routeOrder(10) });
    await screen.findByText('商品-10');
    resolveFirst?.({ success: true, data: routeOrder(9) });
    await waitFor(() => expect(screen.queryByText('商品-9')).not.toBeInTheDocument());
    expect(screen.getByText('商品-10')).toBeInTheDocument();
  });

  it('resets sending state when switching sessions while a message is pending', async () => {
    let resolveSend: ((value: unknown) => void) | undefined;
    chatMocks.getList.mockResolvedValue({ success: true, data: [session, secondSession] });
    chatMocks.getMessages.mockResolvedValue({ success: true, data: [] });
    chatMocks.sendMessage.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        }),
    );
    render(
      <MemoryRouter initialEntries={['/chat']}>
        <Routes>
          <Route path="/chat" element={<Chat />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByText('测试商品');
    const input = screen.getByPlaceholderText(/输入消息/);
    fireEvent.change(input, { target: { value: '迟到消息' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    fireEvent.click(screen.getByRole('button', { name: /另一个同学/ }));
    fireEvent.change(input, { target: { value: '新会话消息' } });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '发送消息' })).not.toBeDisabled(),
    );
    resolveSend?.({ success: true, data: message(999) });
    expect(screen.queryByText('消息 999')).not.toBeInTheDocument();
  });

  it.each(['', '0', '-1', '9e0', '1.5', '9007199254740993'])(
    '无效回执编号 %s 不请求或展示订单',
    async (value) => {
      render(
        <MemoryRouter initialEntries={['/order-success?orderId=' + value]}>
          <OrderSuccess />
        </MemoryRouter>,
      );
      expect(await screen.findByText('暂时无法确认订单')).toBeVisible();
      expect(orderMocks.getDetail).not.toHaveBeenCalled();
      expect(screen.queryByText('下单成功')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '重新加载' })).not.toBeInTheDocument();
    },
  );
  it('订单编号与回执不一致时不展示商品或联系卖家的入口', async () => {
    render(
      <MemoryRouter initialEntries={['/order-success?orderId=10']}>
        <OrderSuccess />
      </MemoryRouter>,
    );
    expect(await screen.findByText('暂时无法确认订单')).toBeVisible();
    expect(screen.queryByText('测试商品')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '联系卖家' })).not.toBeInTheDocument();
  });
  it('收货需要二次确认，取消对话框不会更新交易', async () => {
    orderMocks.getDetail.mockResolvedValue({
      success: true,
      data: { ...order, status: 'SHIPPED' },
    });
    render(
      <MemoryRouter initialEntries={['/order/9']}>
        <Routes>
          <Route path="/order/:id" element={<OrderDetail />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: '确认收货' }));
    expect(await screen.findByRole('dialog', { name: '确认已经收到商品？' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '再想想' }));
    expect(orderMocks.complete).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('消息发送完成后保留等待期间输入的下一条内容', async () => {
    let finish!: (v: unknown) => void;
    chatMocks.getMessages.mockResolvedValue({ success: true, data: [] });
    chatMocks.sendMessage.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <MemoryRouter initialEntries={['/chat']}>
        <Chat />
      </MemoryRouter>,
    );
    const input = await screen.findByLabelText('输入消息');
    fireEvent.change(input, { target: { value: '第一条' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    fireEvent.change(input, { target: { value: '下一条' } });
    finish({ success: true, data: { ...message(33), senderId: 1, content: '第一条' } });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '发送消息' })).not.toBeDisabled(),
    );
    expect(input).toHaveValue('下一条');
  });
});
