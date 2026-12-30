import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { createAppQueryClient } from '../../lib/queryClient';
import Marketplace from '../Marketplace';
import SearchResults from '../SearchResults';

const mountCatalog = (url = '/market') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <QueryClientProvider client={createAppQueryClient()}>
        {url.startsWith('/search') ? <SearchResults /> : <Marketplace />}
      </QueryClientProvider>
    </MemoryRouter>,
  );

const publishCategoryOrder = [
  '全部',
  '数码产品',
  '书籍教材',
  '生活用品',
  '衣物鞋帽',
  '美妆护肤',
  '运动器材',
  '其他',
] as const;

vi.mock('../../components/Navbar', () => ({
  default: () => <div>Navbar</div>,
}));

vi.mock('../../components/AuthModal', () => ({
  default: () => null,
}));

vi.mock('../../components/ProductCard', () => ({
  default: ({ product }: any) => <div>{product.title}</div>,
}));

vi.mock('rc-slider/assets/index.css', () => ({}));

vi.mock('rc-slider', () => ({
  default: ({
    value,
    onChange,
  }: {
    value: number | [number, number];
    onChange: (nextValue: [number, number]) => void;
  }) => {
    const currentRange = Array.isArray(value) ? value : [0, value];

    return (
      <div>
        <div data-testid="price-range-value">{currentRange.join('-')}</div>
        <button type="button" onClick={() => onChange([100, 500])}>
          设置价格区间100-500
        </button>
        <button type="button" onClick={() => onChange([800, 900])}>
          设置价格区间800-900
        </button>
        <button type="button" onClick={() => onChange([1000, 1000])}>
          设置价格区间1000以上
        </button>
      </div>
    );
  },
}));

const apiMocks = vi.hoisted(() => ({
  productApi: {
    getCategories: vi.fn(),
    getList: vi.fn(),
  },
}));

vi.mock('../../api', () => apiMocks);

const mockProducts = [
  {
    id: 1,
    title: '低价商品',
    description: 'A',
    price: 50,
    status: 'ON_SALE',
    sellerId: 1,
    viewCount: 0,
    createdAt: '2026-04-01T08:00:00.000Z',
    updatedAt: '2026-04-01T08:00:00.000Z',
    images: [],
    seller: {
      profile: {
        nickname: '卖家A',
      },
    },
  },
  {
    id: 2,
    title: '中价商品',
    description: 'B',
    price: 300,
    status: 'ON_SALE',
    sellerId: 2,
    viewCount: 0,
    createdAt: '2026-04-01T08:00:00.000Z',
    updatedAt: '2026-04-01T08:00:00.000Z',
    images: [],
    seller: {
      profile: {
        nickname: '卖家B',
      },
    },
  },
  {
    id: 3,
    title: '高价商品',
    description: 'C',
    price: 700,
    status: 'ON_SALE',
    sellerId: 3,
    viewCount: 0,
    createdAt: '2026-04-01T08:00:00.000Z',
    updatedAt: '2026-04-01T08:00:00.000Z',
    images: [],
    seller: {
      profile: {
        nickname: '卖家C',
      },
    },
  },
  {
    id: 4,
    title: '1k+商品',
    description: 'D',
    price: 1500,
    status: 'ON_SALE',
    sellerId: 4,
    viewCount: 0,
    createdAt: '2026-04-01T08:00:00.000Z',
    updatedAt: '2026-04-01T08:00:00.000Z',
    images: [],
    seller: {
      profile: {
        nickname: '卖家D',
      },
    },
  },
];

describe('Marketplace', () => {
  const originalConsoleError = console.error;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation((message, ...args) => {
      if (typeof message === 'string' && message.includes('not wrapped in act')) {
        return;
      }

      originalConsoleError(message, ...args);
    });

    apiMocks.productApi.getCategories.mockResolvedValue({
      success: true,
      data: [],
    });
    apiMocks.productApi.getList.mockResolvedValue({
      success: true,
      data: {
        content: mockProducts,
        totalElements: mockProducts.length,
        totalPages: 1,
        size: 20,
        number: 0,
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // 先等防抖后的请求和筛选结果都完成，再核对列表，避免断言落在加载占位期间。
  const waitForPriceResults = async (count: number) => {
    await waitFor(() => expect(apiMocks.productApi.getList).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    await screen.findByText('共 ' + count + ' 件在售闲置', {}, { timeout: 3000 });
  };

  it('filters the rendered list by the selected price range', async () => {
    const user = userEvent.setup();

    mountCatalog();

    expect(await screen.findByText('低价商品')).toBeInTheDocument();
    expect(screen.getByText('中价商品')).toBeInTheDocument();
    expect(screen.getByText('高价商品')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '设置价格区间100-500' }));

    await waitForPriceResults(1);
    expect(screen.queryByText('低价商品')).not.toBeInTheDocument();
    expect(screen.getByText('中价商品')).toBeInTheDocument();
    expect(screen.queryByText('高价商品')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(apiMocks.productApi.getList).toHaveBeenLastCalledWith(
        expect.objectContaining({
          minPrice: 100,
          maxPrice: 500,
        }),
      );
    });
  });

  it('shows an empty state when no products match the selected price range', async () => {
    const user = userEvent.setup();

    mountCatalog();

    expect(await screen.findByText('中价商品')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '设置价格区间800-900' }));

    await waitForPriceResults(0);
    expect(screen.queryByText('低价商品')).not.toBeInTheDocument();
    expect(screen.queryByText('中价商品')).not.toBeInTheDocument();
    expect(screen.queryByText('高价商品')).not.toBeInTheDocument();
    expect(screen.getByText(/没有符合当前价格区间的商品/)).toBeInTheDocument();
  });

  it('keeps products above 1000 visible when the slider is set to the 1k+ range', async () => {
    const user = userEvent.setup();

    mountCatalog();

    expect(await screen.findByText('1k+商品')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '设置价格区间1000以上' }));

    await waitForPriceResults(1);
    expect(screen.queryByText('低价商品')).not.toBeInTheDocument();
    expect(screen.queryByText('中价商品')).not.toBeInTheDocument();
    expect(screen.queryByText('高价商品')).not.toBeInTheDocument();
    expect(screen.getByText('1k+商品')).toBeInTheDocument();

    await waitFor(() => {
      expect(apiMocks.productApi.getList).toHaveBeenLastCalledWith(
        expect.objectContaining({
          minPrice: 1000,
        }),
      );
      expect(apiMocks.productApi.getList).toHaveBeenLastCalledWith(
        expect.not.objectContaining({
          maxPrice: expect.any(Number),
        }),
      );
    });
  });

  it('renders all categories in publish order without clipping the mobile list', async () => {
    apiMocks.productApi.getCategories.mockResolvedValue({
      success: true,
      data: [
        { id: 7, name: '其他' },
        { id: 3, name: '生活用品' },
        { id: 5, name: '美妆护肤' },
        { id: 1, name: '数码产品' },
        { id: 6, name: '运动器材' },
        { id: 4, name: '衣物鞋帽' },
        { id: 2, name: '书籍教材' },
      ],
    });

    mountCatalog();

    await screen.findByRole('button', { name: '数码产品' });

    const categoryBar = screen.getByTestId('marketplace-category-bar');
    const categoryList = screen.getByTestId('marketplace-category-list');
    const categoryButtons = screen
      .getAllByRole('button')
      .map((button) => button.textContent?.trim())
      .filter((label): label is string =>
        publishCategoryOrder.includes(label as (typeof publishCategoryOrder)[number]),
      );

    expect(categoryBar.className).toContain('flex-1');
    expect(categoryBar.className).not.toContain('overflow-x-auto');
    expect(categoryBar.className).not.toContain('overflow-y-hidden');
    expect(categoryList.className).toContain('flex-wrap');
    expect(categoryList.className).toContain('grid-cols-4');
    expect(categoryList.className).not.toContain('max-h-24');
    expect(categoryList.className).not.toContain('max-h-20');
    expect(categoryButtons).toEqual(publishCategoryOrder);
  });

  it('loads the next page and appends products when clicking load more', async () => {
    const user = userEvent.setup();

    apiMocks.productApi.getList
      .mockResolvedValueOnce({
        success: true,
        data: {
          content: mockProducts.slice(0, 2),
          totalElements: 4,
          totalPages: 2,
          size: 2,
          number: 0,
        },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          content: mockProducts.slice(2, 4),
          totalElements: 4,
          totalPages: 2,
          size: 2,
          number: 1,
        },
      });

    mountCatalog();

    expect(await screen.findByText('低价商品')).toBeInTheDocument();
    const loadMoreBtn = await screen.findByRole('button', { name: '加载更多商品' });
    await user.click(loadMoreBtn);

    expect(await screen.findByText('高价商品')).toBeInTheDocument();
    expect(screen.getByText('低价商品')).toBeInTheDocument();
    expect(apiMocks.productApi.getList).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1 }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '加载更多商品' })).not.toBeInTheDocument();
    });
  });

  it('保留搜索关键词和校区，切换视图时不重新请求商品', async () => {
    const user = userEvent.setup();
    mountCatalog('/search?q=教材&location=下沙校区&sort=priceDesc');
    await screen.findByText('中价商品');
    expect(apiMocks.productApi.getList).toHaveBeenLastCalledWith(
      expect.objectContaining({
        keyword: '教材',
        location: '下沙校区',
        sort: 'priceDesc',
        page: 0,
      }),
    );
    await user.click(screen.getByRole('button', { name: '列表视图' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '列表视图' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    expect(apiMocks.productApi.getList).toHaveBeenCalledTimes(1);
  });
  it('分类失效时说明原因，清除分类后再加载集市', async () => {
    const user = userEvent.setup();
    mountCatalog('/market?category=已撤销分类');
    expect(await screen.findByText('这个分类已不可用')).toBeVisible();
    expect(apiMocks.productApi.getList).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '查看全部分类' }));
    expect(await screen.findByText('低价商品')).toBeVisible();
  });
  it('空搜索和颠倒的价格区间不会请求全部商品', async () => {
    const first = mountCatalog('/search?q=%20');
    expect(await screen.findByText('想找点什么？')).toBeVisible();
    first.unmount();
    mountCatalog('/market?min=500&max=200');
    expect(await screen.findByText('请检查价格区间')).toBeVisible();
    expect(apiMocks.productApi.getList).not.toHaveBeenCalled();
  });
});
