import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MyProducts from '../MyProducts';

const apiMocks = vi.hoisted(() => ({
  userApi: { getMyProducts: vi.fn() },
  productApi: { getCategories: vi.fn() },
}));

vi.mock('../../api', () => apiMocks);
vi.mock('../../components/Navbar', () => ({ default: () => <div>Navbar</div> }));
vi.mock('../../components/Footer', () => ({ default: () => <div>Footer</div> }));
vi.mock('../../components/LazyLottie', () => ({ default: () => null }));
vi.mock('../../components/EditProductModal', () => ({ default: () => null }));
vi.mock('../../assets/Loader-cat.json', () => ({ default: {} }));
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

    render(<MyProducts />);
    await screen.findByRole('button', { name: '已售出' });
    await act(async () => {
      await screen.getByRole('button', { name: '已售出' }).click();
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
});
