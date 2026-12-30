import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import Navbar from '../Navbar';

const mockNavigate = vi.hoisted(() => vi.fn());
const authMocks = vi.hoisted(() => ({
  logout: vi.fn(),
  useAuthSession: vi.fn(),
}));
const chatApiMocks = vi.hoisted(() => ({
  getList: vi.fn(),
  markAsRead: vi.fn(),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('../../lib/auth', () => authMocks);

vi.mock('../../api', () => ({
  chatApi: chatApiMocks,
}));

vi.mock('../AuthModal', () => ({
  default: () => null,
}));

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
      <div {...props}>{children}</div>
    ),
    button: ({
      children,
      whileHover: _whileHover,
      whileTap: _whileTap,
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
      whileHover?: unknown;
      whileTap?: unknown;
    }) => <button {...props}>{children}</button>,
  },
  AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

describe('Navbar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMocks.logout.mockResolvedValue(undefined);
    authMocks.useAuthSession.mockReturnValue({
      status: 'authenticated',
      user: {
        id: 7,
        studentId: '20240007',
        role: 'USER',
        profile: {
          name: 'Test Student',
          campus: '西溪校区',
        },
      },
    });
    chatApiMocks.getList.mockResolvedValue({ success: true, data: [] });
  });

  it.each(['/', '/market'])('导航栏在 %s 按页面决定是否显示搜索框', (route) => {
    authMocks.useAuthSession.mockReturnValue({ status: 'unauthenticated', user: null });
    render(
      <MemoryRouter initialEntries={[route]}>
        <Navbar />
      </MemoryRouter>,
    );
    const search = screen.queryByLabelText('搜索商品');
    if (route === '/') {
      expect(search).toBeNull();
      expect(screen.queryByRole('button', { name: '搜索' })).toBeNull();
    } else {
      expect(search).toBeInTheDocument();
    }
  });

  it('renders UniMart brand and calls server-backed logout when signing out', async () => {
    const user = userEvent.setup();

    render(
      <BrowserRouter>
        <Navbar />
      </BrowserRouter>,
    );

    expect(await screen.findByRole('link', { name: /Uni\s*Mart/i })).toBeInTheDocument();

    await act(async () => user.click(screen.getByRole('button', { name: '账户菜单' })));
    const logoutButton = screen.getByRole('button', { name: /退出登录/ });
    await act(async () => user.click(logoutButton));

    await waitFor(() => {
      expect(authMocks.logout).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith('/');
    });
  });
});
