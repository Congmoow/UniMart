import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Admin from '../Admin';
import { QueryClientProvider } from '@tanstack/react-query';
import { createAppQueryClient } from '../../lib/queryClient';
const renderAdmin = () =>
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <Admin />
    </QueryClientProvider>,
  );

const mockNavigate = vi.hoisted(() => vi.fn());
const mockIsAdmin = vi.hoisted(() => vi.fn());
const toastState = vi.hoisted(() => ({
  toasts: [],
  removeToast: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}));

const adminApiMocks = vi.hoisted(() => ({
  getStatistics: vi.fn(),
  getAllUsers: vi.fn(),
  toggleUserStatus: vi.fn(),
  getAllProducts: vi.fn(),
  deleteProduct: vi.fn(),
  getAllOrders: vi.fn(),
  getAllCategories: vi.fn(),
  createCategory: vi.fn(),
  deleteCategory: vi.fn(),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('../../lib/auth', () => ({
  isAdmin: () => mockIsAdmin(),
}));

vi.mock('../../api', () => ({
  adminApi: adminApiMocks,
}));

vi.mock('../../hooks/useToast', () => ({
  useToast: () => toastState,
}));

vi.mock('../../components/ToastContainer', () => ({
  default: () => null,
}));

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('recharts', () => {
  const MockChart = () => <div data-testid="chart" />;
  const MockContainer = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;

  return {
    ResponsiveContainer: MockContainer,
    AreaChart: MockChart,
    BarChart: MockChart,
    LineChart: MockChart,
    PieChart: MockChart,
    Pie: MockChart,
    Area: MockChart,
    Bar: MockChart,
    Line: MockChart,
    Cell: () => null,
    CartesianGrid: () => null,
    XAxis: () => null,
    YAxis: () => null,
    Tooltip: () => null,
    Legend: () => null,
  };
});

describe('Admin page', () => {
  const originalConsoleError = console.error;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation((message, ...args) => {
      if (typeof message === 'string' && message.includes('not wrapped in act')) {
        return;
      }

      originalConsoleError(message, ...args);
    });
    mockIsAdmin.mockReturnValue(true);
    adminApiMocks.getStatistics.mockResolvedValue({
      success: true,
      data: {
        totalUsers: 12,
        totalProducts: 8,
        totalOrders: 5,
        activeUsers: 4,
        todayUsers: 2,
        todayProducts: 1,
        todayOrders: 1,
        orderStatusDistribution: [{ status: 'PENDING', count: 2 }],
        salesTrend: [{ date: '2026-04-01', amount: 128 }],
        userGrowthTrend: [{ month: '2026-04', users: 12, newUsers: 2 }],
      },
    });
    adminApiMocks.getAllCategories.mockResolvedValue({
      success: true,
      data: [
        { id: 1, name: '数码产品', productCount: 3 },
        { id: 2, name: '书籍教材', productCount: 2 },
      ],
    });
    adminApiMocks.getAllUsers.mockResolvedValue({
      success: true,
      data: {
        users: [
          {
            id: 1,
            studentId: '20230001',
            phone: '13800138000',
            role: 'USER',
            enabled: true,
            createdAt: '2026-04-01T08:00:00.000Z',
            updatedAt: '2026-04-01T08:00:00.000Z',
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      },
    });
    adminApiMocks.getAllProducts.mockResolvedValue({
      success: true,
      data: { products: [], total: 0, page: 1, pageSize: 20, totalPages: 0 },
    });
    adminApiMocks.getAllOrders.mockResolvedValue({
      success: true,
      data: { orders: [], total: 0, page: 1, pageSize: 20, totalPages: 0 },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('redirects non-admin users away from the admin page', async () => {
    mockIsAdmin.mockReturnValue(false);

    renderAdmin();

    await waitFor(() => {
      expect(toastState.error).toHaveBeenCalledWith('您没有管理员权限');
      expect(mockNavigate).toHaveBeenCalledWith('/');
    });
  });

  it('renders clean dashboard text and switches to typed user management data', async () => {
    const user = userEvent.setup();

    renderAdmin();

    expect(await screen.findByRole('heading', { name: '管理后台' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '数据概览' })).toBeInTheDocument();
    expect(await screen.findByText('数码产品')).toBeInTheDocument();
    expect(screen.getByText('书籍教材')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /用户管理/i }));

    expect(await screen.findByText('20230001')).toBeInTheDocument();
    expect(screen.getByText('共 1 位用户')).toBeInTheDocument();
  });

  it('概览标注实际统计口径，区分已启用账号和订单金额', async () => {
    renderAdmin();
    expect(await screen.findByText('已启用账号')).toBeVisible();
    expect(screen.getByText('近 7 天下单金额')).toBeVisible();
    expect(screen.getByText(/已排除取消订单/)).toBeVisible();
  });
  it('默认隐藏联系方式，取消停用时不提交变更', async () => {
    const user = userEvent.setup();
    renderAdmin();
    await user.click(screen.getByRole('button', { name: '用户管理' }));
    expect(await screen.findByText('138••••8000')).toBeVisible();
    expect(screen.queryByText('13800138000')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '查看手机号' }));
    expect(await screen.findByText('13800138000')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '停用账号' }));
    expect(await screen.findByRole('dialog', { name: '停用账号' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: '取消' }));
    expect(adminApiMocks.toggleUserStatus).not.toHaveBeenCalled();
  });
  it('新增分类时提示重名，删除前说明商品仍会保留', async () => {
    const user = userEvent.setup();
    renderAdmin();
    await user.click(screen.getByRole('button', { name: '分类管理' }));
    await screen.findByText('共 2 个分类');
    await user.click(screen.getByRole('button', { name: '新增分类' }));
    await user.type(screen.getByLabelText('分类名称'), ' 数码产品 ');
    expect(screen.getByRole('button', { name: '创建分类' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '取消' }));
    await user.click(screen.getAllByRole('button', { name: '删除' })[0]);
    expect(await screen.findByText(/3 件商品将保留/)).toBeVisible();
    expect(adminApiMocks.deleteCategory).not.toHaveBeenCalled();
  });
});
