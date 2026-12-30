import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { createAppQueryClient } from '../../lib/queryClient';
import Checkout from '../Checkout';

const api = vi.hoisted(() => ({
  productApi: { getDetail: vi.fn() },
  orderApi: { create: vi.fn() },
  userApi: { getProfile: vi.fn(), updateProfile: vi.fn() },
}));
vi.mock('../../api', () => api);
vi.mock('../../lib/auth', () => ({
  useAuthSession: () => ({ user: { id: 3, profile: { name: '买家' } } }),
}));
vi.mock('../../components/Navbar', () => ({ default: () => null }));
const item = {
  id: 42,
  sellerId: 7,
  title: '摄影教材',
  price: 29,
  status: 'ON_SALE',
  location: '下沙校区',
  images: [],
};
function Receipt() {
  return <p>{useLocation().search}</p>;
}
function mount() {
  return render(
    <QueryClientProvider client={createAppQueryClient()}>
      <MemoryRouter initialEntries={['/checkout/42']}>
        <Routes>
          <Route path="/checkout/:id" element={<Checkout />} />
          <Route path="/order-success" element={<Receipt />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('下单核对', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.productApi.getDetail.mockResolvedValue({ success: true, data: item });
    api.userApi.getProfile.mockResolvedValue({
      success: true,
      data: { id: 3, phone: '13800000000', name: '买家' },
    });
  });
  it.each([
    [{ sellerId: 3 }, '这是你发布的商品'],
    [{ status: 'RESERVED' }, '商品已预订'],
    [{ status: 'SOLD' }, '商品已售出'],
  ])('不可下单时隐藏提交入口 %o', async (change, label) => {
    api.productApi.getDetail.mockResolvedValue({ success: true, data: { ...item, ...change } });
    mount();
    expect(await screen.findByText(label)).toBeVisible();
    expect(screen.queryByRole('button', { name: '提交订单' })).not.toBeInTheDocument();
  });
  it('无效手机号聚焦到字段，修改仅用于本次订单', async () => {
    api.orderApi.create.mockResolvedValue({ success: true, data: { id: 11 } });
    mount();
    const phone = await screen.findByDisplayValue('13800000000');
    const submit = screen.getByRole('button', { name: '提交订单' });
    fireEvent.change(phone, { target: { value: '111' } });
    fireEvent.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent('手机号格式不正确');
    expect(phone).toHaveFocus();
    expect(api.orderApi.create).not.toHaveBeenCalled();
    fireEvent.change(phone, { target: { value: '13900000000' } });
    fireEvent.click(screen.getByRole('radio', { name: /送货上门/ }));
    fireEvent.change(screen.getByLabelText('交接地点'), { target: { value: '  图书馆正门  ' } });
    fireEvent.click(submit);
    expect(await screen.findByText('?orderId=11')).toBeVisible();
    expect(api.orderApi.create).toHaveBeenCalledWith({
      productId: 42,
      contactName: '买家',
      contactPhone: '13900000000',
      meetLocation: '图书馆正门',
      remark: 'tradeMethod=delivery;paymentMethod=offline',
    });
    expect(api.userApi.updateProfile).not.toHaveBeenCalled();
  });
  it('网络中断后引导核对记录，不让用户重复下单', async () => {
    api.orderApi.create.mockRejectedValue(new Error('网络断开'));
    mount();
    await screen.findByDisplayValue('13800000000');
    fireEvent.click(screen.getByRole('button', { name: '提交订单' }));
    expect(await screen.findByRole('link', { name: '去我的订单核对' })).toHaveAttribute(
      'href',
      '/my-orders',
    );
    expect(screen.getByRole('alert')).toHaveFocus();
    expect(screen.queryByRole('button', { name: '提交订单' })).not.toBeInTheDocument();
    expect(api.orderApi.create).toHaveBeenCalledTimes(1);
  });
  it('迟到的个人资料不会覆盖正在填写的称呼', async () => {
    let done!: (result: unknown) => void;
    api.userApi.getProfile.mockImplementation(
      () =>
        new Promise((resolve) => {
          done = resolve;
        }),
    );
    mount();
    const name = await screen.findByLabelText('联系人');
    fireEvent.change(name, { target: { value: '面交联系人' } });
    done({ success: true, data: { id: 3, name: '账户姓名', phone: '13800000000' } });
    await waitFor(() => expect(screen.getByLabelText('联系电话')).toHaveValue('13800000000'));
    expect(name).toHaveValue('面交联系人');
  });
});
