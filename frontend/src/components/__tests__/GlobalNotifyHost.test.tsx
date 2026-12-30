import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import GlobalNotifyHost from '../GlobalNotifyHost';
import { confirmAction, notify } from '../../lib/notify';

describe('GlobalNotifyHost', () => {
  it('displays global toast notifications emitted via notify helper', async () => {
    render(<GlobalNotifyHost />);

    act(() => {
      notify.error('发布失败，请检查表单内容');
    });

    expect(await screen.findByText('发布失败，请检查表单内容')).toBeInTheDocument();
  });

  it('resolves confirmAction promise according to user choice', async () => {
    const user = userEvent.setup();
    render(<GlobalNotifyHost />);

    let confirmed: boolean | undefined;
    act(() => {
      void confirmAction({
        title: '确认删除商品',
        description: '删除后将不再显示在列表中。',
        confirmText: '确认删除',
        tone: 'danger',
      }).then((result) => {
        confirmed = result;
      });
    });

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('确认删除商品')).toBeInTheDocument();

    await act(async () => user.click(screen.getByRole('button', { name: '确认删除' })));
    expect(confirmed).toBe(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    let cancelled: boolean | undefined;
    act(() => {
      void confirmAction({
        title: '二次确认',
        description: '测试取消',
        cancelText: '再想想',
      }).then((result) => {
        cancelled = result;
      });
    });

    await act(async () => user.click(screen.getByRole('button', { name: '再想想' })));
    expect(cancelled).toBe(false);
  });
});
