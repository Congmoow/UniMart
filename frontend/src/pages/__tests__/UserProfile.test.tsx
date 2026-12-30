import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UserProfile from '../UserProfile';

const mockNavigate = vi.fn();
const mockUseParams = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useParams: () => mockUseParams(),
    Link: ({ to, children }: any) => <a href={to}>{children}</a>,
  };
});

vi.mock('../../components/Navbar', () => ({
  default: () => <div>Navbar</div>,
}));

vi.mock('../../components/AuthModal', () => ({
  default: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div>Auth Modal</div> : null),
}));

vi.mock('../../components/ProductCard', () => ({
  default: ({ product }: any) => <div>{product.title}</div>,
}));

vi.mock('../../components/EditProfileModal', () => ({
  default: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div role="dialog" aria-label="编辑资料" /> : null,
}));

const authState = vi.hoisted(() => ({
  isAuthenticated: vi.fn(),
  getCurrentUser: vi.fn(),
  updateAuthSessionUser: vi.fn(),
  useAuthSession: vi.fn(),
}));

vi.mock('../../lib/auth', () => authState);

const apiMocks = vi.hoisted(() => ({
  userApi: {
    getProfile: vi.fn(),
    getUserProducts: vi.fn(),
  },
  chatApi: {
    startChat: vi.fn(),
  },
}));

const notifyMocks = vi.hoisted(() => ({
  notify: {
    warning: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock('../../api', () => apiMocks);
vi.mock('../../lib/notify', () => notifyMocks);

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));
const originalConsoleError = console.error;

describe('UserProfile', () => {
  let consoleErrorSpy: { mockRestore: () => void };

  beforeEach(() => {
    vi.clearAllMocks();
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation((message, ...args) => {
      if (typeof message === 'string' && message.includes('not wrapped in act')) {
        return;
      }

      originalConsoleError(message, ...args);
    });
    window.history.replaceState({}, '', '/user/2');
    mockUseParams.mockReturnValue({ id: '2' });
    authState.isAuthenticated.mockReturnValue(true);
    authState.getCurrentUser.mockReturnValue(null);
    authState.updateAuthSessionUser.mockReset();
    authState.useAuthSession.mockReturnValue({
      status: 'authenticated',
      user: {
        id: 1,
        studentId: '20230001',
        role: 'USER',
      },
    });

    apiMocks.userApi.getProfile.mockResolvedValue({
      success: true,
      data: {
        id: 2,
        studentId: '20230002',
        name: 'Seller',
        profile: {
          major: 'Software Engineering',
          grade: '2023',
          campus: 'Zijingang',
          bio: 'Seller bio',
        },
      },
    });
    apiMocks.userApi.getUserProducts.mockResolvedValue({
      success: true,
      data: [
        {
          id: 101,
          title: 'Seller Product',
          price: 88,
          createdAt: new Date().toISOString(),
          images: [],
          sellerId: 2,
        },
      ],
    });
    apiMocks.chatApi.startChat.mockResolvedValue({
      success: true,
      data: {
        id: 999,
      },
    });
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('starts a chat session with the viewed seller when clicking contact', async () => {
    const user = userEvent.setup();

    render(<UserProfile />);

    const contactButton = (await screen.findByText('联系 Ta')).closest(
      'button',
    ) as HTMLButtonElement;
    await user.click(contactButton);

    await waitFor(() => {
      expect(apiMocks.userApi.getUserProducts).toHaveBeenCalledWith(2, 'ON_SALE', {
        limit: 100,
        offset: 0,
      });
      expect(apiMocks.chatApi.startChat).toHaveBeenCalledWith(101);
      expect(mockNavigate).toHaveBeenCalledWith('/chat?sessionId=999');
    });
  });

  it('does not contact a seller through a sold product when the current tab is sold', async () => {
    const user = userEvent.setup();
    apiMocks.userApi.getUserProducts.mockImplementation((_userId: number, status: string) =>
      Promise.resolve({
        success: true,
        data: status === 'SOLD' ? [{ id: 202, title: 'Sold Product' }] : [],
      }),
    );

    render(<UserProfile />);
    const soldTab = screen.getByRole('button', { name: /已卖出/ });
    await user.click(soldTab);
    await screen.findByText('Sold Product');
    await user.click((await screen.findByText('联系 Ta')).closest('button') as HTMLButtonElement);

    await waitFor(() => {
      expect(notifyMocks.notify.warning).toHaveBeenCalledWith('该用户当前没有可联系的在售商品。');
    });
    expect(apiMocks.chatApi.startChat).not.toHaveBeenCalled();
  });

  it('displays nested profile fields after reload', async () => {
    render(<UserProfile />);

    const profileMeta = await screen.findByText(/Software Engineering/, {
      selector: 'p',
    });

    expect(profileMeta).toHaveTextContent('2023');
    expect(screen.getByText('Zijingang')).toBeInTheDocument();
    expect(screen.getByText('Seller bio')).toBeInTheDocument();
  });

  it('renders profile skeletons while the profile request is still pending', async () => {
    let resolveProfile!: (value: any) => void;
    const pendingProfile = new Promise((resolve) => {
      resolveProfile = resolve;
    });

    mockUseParams.mockReturnValue({ id: '2' });
    authState.useAuthSession.mockReturnValue({
      status: 'authenticated',
      user: {
        id: 1,
        studentId: '20230001',
        role: 'USER',
      },
    });
    apiMocks.userApi.getProfile.mockReturnValue(pendingProfile as any);

    const { container } = render(<UserProfile />);

    expect(screen.queryByRole('heading', { name: 'Seller' })).not.toBeInTheDocument();
    expect(screen.queryByText('Zijingang')).not.toBeInTheDocument();
    expect(screen.queryByText(/Software Engineering/)).not.toBeInTheDocument();
    expect(screen.queryByText('Seller bio')).not.toBeInTheDocument();
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThanOrEqual(5);

    await act(async () => {
      resolveProfile({
        success: true,
        data: {
          id: 2,
          studentId: '20230002',
          name: 'Seller',
        },
      });
      await pendingProfile;
    });
  });

  it('persists the sold tab in the URL and restores it after rerender', async () => {
    const user = userEvent.setup();
    const productStatuses: string[] = [];

    apiMocks.userApi.getUserProducts.mockImplementation((_userId: number, status: string) => {
      productStatuses.push(status);
      return Promise.resolve({
        success: true,
        data: [
          {
            id: status === 'SOLD' ? 202 : 101,
            title: status === 'SOLD' ? 'Sold Product' : 'Seller Product',
            price: 88,
            createdAt: new Date().toISOString(),
            images: [],
            sellerId: 2,
          },
        ],
      });
    });

    let unmount!: () => void;
    await act(async () => {
      ({ unmount } = render(<UserProfile />));
      await flushAsync();
    });
    await screen.findByText('Seller Product');

    const soldTab = screen.getByRole('button', { name: /已卖出/ });
    await user.click(soldTab);
    await act(async () => {
      await flushAsync();
    });

    await screen.findByText('Sold Product');
    expect(window.location.search).toBe('?tab=sold');

    apiMocks.userApi.getUserProducts.mockClear();
    productStatuses.length = 0;

    await act(async () => {
      unmount();
      render(<UserProfile />);
      await flushAsync();
    });

    await screen.findByText('Sold Product');
    expect(apiMocks.userApi.getUserProducts).toHaveBeenCalledWith(2, 'SOLD');
    expect(productStatuses[0]).toBe('SOLD');
  });

  it('does not loop or flicker when viewing own profile and syncing auth session cache', async () => {
    window.history.replaceState({}, '', '/user/51');
    mockUseParams.mockReturnValue({ id: '51' });

    let currentSessionUser = {
      id: 51,
      studentId: '2026000001',
      role: 'USER',
    };

    authState.useAuthSession.mockImplementation(() => ({
      status: 'authenticated',
      user: currentSessionUser,
    }));
    authState.updateAuthSessionUser.mockImplementation((nextUser: any) => {
      currentSessionUser = { ...nextUser };
    });

    apiMocks.userApi.getProfile.mockResolvedValue({
      success: true,
      data: {
        id: 51,
        studentId: '2026000001',
        name: '演示同学',
        profile: {
          campus: '下沙校区',
        },
      },
    });
    apiMocks.userApi.getUserProducts.mockResolvedValue({
      success: true,
      data: [],
    });

    const { rerender } = render(<UserProfile />);

    expect(await screen.findByRole('heading', { name: '演示同学' })).toBeInTheDocument();
    expect(authState.updateAuthSessionUser).toHaveBeenCalledTimes(1);

    // Simulate auth store notifying subscriber with the new user object reference.
    rerender(<UserProfile />);
    await act(async () => {
      await flushAsync();
    });

    expect(apiMocks.userApi.getProfile).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: '演示同学' })).toBeInTheDocument();
  });

  it('同一卖家有多件在售商品时，明确选择后才发起会话', async () => {
    const user = userEvent.setup();
    apiMocks.userApi.getUserProducts.mockResolvedValue({
      success: true,
      data: [101, 102].map((id) => ({
        id,
        status: 'ON_SALE',
        title: '器材 ' + id,
        price: 100,
        createdAt: new Date().toISOString(),
        sellerId: 2,
        images: [],
      })),
    });
    render(<UserProfile />);
    await user.click(await screen.findByRole('button', { name: '联系 Ta' }));
    expect(await screen.findByRole('dialog', { name: '想咨询哪件商品？' })).toBeVisible();
    expect(apiMocks.chatApi.startChat).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /器材 102/ }));
    await waitFor(() => expect(apiMocks.chatApi.startChat).toHaveBeenCalledWith(102));
    expect(mockNavigate).toHaveBeenCalledWith('/chat?sessionId=999');
  });

  it('公开资料先加载时，仍在本人登录恢复后打开编辑弹窗', async () => {
    const previous = window.location.href;
    try {
      window.history.replaceState({}, '', '/user/2?edit=1');
      authState.useAuthSession.mockReturnValue({ status: 'loading', user: null });
      const page = render(<UserProfile />);
      await screen.findByRole('heading', { name: 'Seller' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      authState.useAuthSession.mockReturnValue({
        status: 'authenticated',
        user: { id: 1, role: 'USER' },
      });
      page.rerender(<UserProfile />);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      authState.useAuthSession.mockReturnValue({
        status: 'authenticated',
        user: { id: 2, role: 'USER' },
      });
      page.rerender(<UserProfile />);
      expect(await screen.findByRole('dialog', { name: '编辑资料' })).toBeVisible();
    } finally {
      window.history.replaceState({}, '', previous);
    }
  });
});
