import { describe, expect, it, vi, beforeEach, beforeAll, afterAll } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AuthModal from '../AuthModal';

vi.mock('../../api', () => ({
  authApi: {
    login: vi.fn(),
    register: vi.fn(),
    resetPassword: vi.fn(),
  },
}));

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, whileHover, whileTap, layout, layoutId, ...props }: any) => (
      <div {...props}>{children}</div>
    ),
    h2: ({ children, whileHover, whileTap, layout, layoutId, ...props }: any) => (
      <h2 {...props}>{children}</h2>
    ),
    p: ({ children, whileHover, whileTap, layout, layoutId, ...props }: any) => (
      <p {...props}>{children}</p>
    ),
  },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}));

// jsdom 尚未实现原生对话框的打开和关闭。
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

it('未登录找回密码只显示帮助，不收集密码或发送重置请求', async () => {
  const { authApi } = await import('../../api');
  const user = userEvent.setup();
  render(<AuthModal isOpen onClose={vi.fn()} onLoginSuccess={vi.fn()} />);

  await act(async () => user.click(screen.getByRole('button', { name: '忘记密码？' })));
  expect(screen.getByRole('dialog', { name: '账号登录与注册' })).toBeVisible();
  expect(screen.getByText(/暂不支持未登录直接重置密码/)).toBeVisible();
  expect(document.querySelector('input[type="password"]')).toBeNull();
  expect(authApi.resetPassword).not.toHaveBeenCalled();
  await act(async () => user.click(screen.getByRole('button', { name: '返回登录' })));
  expect(screen.getByLabelText('密码')).toHaveAttribute('type', 'password');
});

describe('AuthModal register validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('validates register form with the shared Zod schema before calling the API', async () => {
    const { authApi } = await import('../../api');
    const user = userEvent.setup();

    render(<AuthModal isOpen={true} onClose={vi.fn()} onLoginSuccess={vi.fn()} />);

    await act(async () => {
      await user.click(screen.getByRole('button', { name: '去注册' }));
    });

    await act(async () => {
      await user.type(screen.getByLabelText('学号'), '2023b46037');
      await user.type(screen.getByLabelText('密码'), '123');
    });

    await act(async () => {
      await user.click(screen.getByRole('button', { name: '立即注册' }));
    });

    await waitFor(() => {
      expect(screen.getByText('密码长度不能少于 6 位')).toBeInTheDocument();
      expect(authApi.register).not.toHaveBeenCalled();
    });
  });
});
