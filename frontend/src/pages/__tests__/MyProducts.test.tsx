import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import MyProducts from '../MyProducts';
import { confirmAction } from '../../lib/notify';

const apiMocks = vi.hoisted(() => ({
  userApi: { getMyProducts: vi.fn() },
  productApi: { getCategories: vi.fn(), updateStatus: vi.fn() },
}));

vi.mock('../../api', () => apiMocks);
vi.mock('../../components/Navbar', () => ({ default: () => <div>Navbar</div> }));
vi.mock('../../components/Footer', () => ({ default: () => <div>Footer</div> }));
vi.mock('../../components/EditProductModal', () => ({ default: () => null }));
vi.mock('../../lib/notify', () => ({
  confirmAction: vi.fn().mockResolvedValue(false),
  notify: { info: vi.fn(), success: vi.fn(), error: vi.fn() },
}));
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
    useNavigate: () => vi.fn(),
  };
});
vi.mock('framer-motion', () => ({
  motion: { div: ({ children, ...props }: any) => <div {...props}>{children}</div> },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}));

const product = (id: number, status: 'ON_SALE' | 'SOLD') => ({
  id,
  title: `${status}-${id}`,
  description: '商品',
  price: 10,
  status,
  sellerId: 1,
  viewCount: 0,
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
  images: [],
  seller: { id: 1, studentId: 'seller' },
});

describe('MyProducts asynchronous filtering', () => {
  it('keeps the newest ALL response when a previous SOLD request resolves later', async () => {
    let resolveInitial!: (value: unknown) => void;
    let resolveSold!: (value: unknown) => void;
    let resolveAll!: (value: unknown) => void;
    apiMocks.productApi.getCategories.mockResolvedValue({ success: true, data: [] });
    apiMocks.userApi.getMyProducts
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveInitial = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSold = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveAll = resolve;
          }),
      );

    render(
      <MemoryRouter>
        <MyProducts />
      </MemoryRouter>,
    );
    await screen.findByRole('button', { name: '已售出' });
    await act(async () => {
      await screen.getByRole('button', { name: '已售出' }).click();
    });
    await act(async () => {
      await screen.getByRole('button', { name: '全部' }).click();
    });

    resolveAll({ success: true, data: [product(3, 'ON_SALE')] });
    await screen.findByText('ON_SALE-3');
    resolveSold({ success: true, data: [product(2, 'SOLD')] });
    resolveInitial({ success: true, data: [product(1, 'ON_SALE')] });

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText('ON_SALE-3')).toBeInTheDocument();
    expect(screen.queryByText('SOLD-2')).not.toBeInTheDocument();
    expect(screen.queryByText('ON_SALE-1')).not.toBeInTheDocument();
  });

  it('在售商品跨页时，标记已售后从第一页重新加载，不漏掉原第 101 件', async () => {
    const initial = Array.from({ length: 101 }, (_, i) => product(i + 1, 'ON_SALE'));
    initial[0].title = '边界商品甲';
    initial[100].title = '边界商品乙';
    apiMocks.productApi.getCategories.mockResolvedValue({ success: true, data: [] });
    apiMocks.userApi.getMyProducts
      .mockResolvedValueOnce({ success: true, data: initial.slice(0, 100) })
      .mockResolvedValueOnce({ success: true, data: initial.slice(1) });
    vi.mocked(confirmAction).mockResolvedValueOnce(true);
    apiMocks.productApi.updateStatus.mockResolvedValueOnce({ success: true });
    render(
      <MemoryRouter initialEntries={['/my-products?status=ON_SALE&q=边界']}>
        <MyProducts />
      </MemoryRouter>,
    );
    expect(await screen.findByText('边界商品甲')).toBeVisible();
    expect(screen.queryByText('边界商品乙')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '标记已售' }));
    expect(await screen.findByText('边界商品乙')).toBeVisible();
    expect(screen.queryByText('边界商品甲')).toBeNull();
    expect(apiMocks.productApi.updateStatus).toHaveBeenCalledWith(1, 'SOLD');
    expect(apiMocks.userApi.getMyProducts).toHaveBeenLastCalledWith('ON_SALE', {
      limit: 100,
      offset: 0,
    });
  });
});
