import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ListingEditor from '../ListingEditor';
const uploadImage = vi.hoisted(() => vi.fn());
vi.mock('../../api', () => ({ fileApi: { uploadImage } }));
const key = 'um:publish:1';
const saved = {
  title: '旧标题',
  description: '这本书有少量笔记',
  location: '下沙校区',
  categoryName: '书籍教材',
  price: '35',
  originalPrice: '',
  images: ['/a.webp', '/b.webp'],
};

describe('发布和编辑闲置', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.setItem(key, JSON.stringify(saved));
    sessionStorage.removeItem('um:publish:2');
  });
  it('同标签页保留原草稿，用户可以选择只替换首页带入的标题', () => {
    render(<ListingEditor draftKey={key} categories={[]} preset="新标题" onSave={vi.fn()} />);
    expect(screen.getByLabelText('商品标题')).toHaveValue('旧标题');
    fireEvent.click(screen.getByRole('button', { name: '改用首页填写的标题' }));
    expect(screen.getByLabelText('商品标题')).toHaveValue('新标题');
    expect(JSON.parse(sessionStorage.getItem(key)!)).toMatchObject({ ...saved, title: '新标题' });
  });
  it('账号之间不共享草稿，确认弹窗不可用时不会清空内容', async () => {
    const view = render(<ListingEditor draftKey="um:publish:2" categories={[]} onSave={vi.fn()} />);
    expect(screen.getByLabelText('商品标题')).toHaveValue('');
    view.unmount();
    render(<ListingEditor draftKey={key} categories={[]} onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '清空填写' }));
    await Promise.resolve();
    expect(screen.getByLabelText('商品标题')).toHaveValue('旧标题');
  });
  it('按封面顺序提交，失败保留草稿，成功后清理', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('保存失败')).mockResolvedValue(undefined);
    render(<ListingEditor draftKey={key} categories={[]} onSave={save} />);
    fireEvent.click(screen.getByRole('button', { name: '设为封面' }));
    fireEvent.click(screen.getByRole('button', { name: '立即发布' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败');
    expect(JSON.parse(sessionStorage.getItem(key)!).images).toEqual(['/b.webp', '/a.webp']);
    expect(save).toHaveBeenCalledWith({
      ...saved,
      price: 35,
      originalPrice: null,
      images: ['/b.webp', '/a.webp'],
    });
    fireEvent.click(screen.getByRole('button', { name: '立即发布' }));
    await waitFor(() => expect(sessionStorage.getItem(key)).toBeNull());
  });
  it('图片上传失败时阻止提交，重试后保留原封面', async () => {
    uploadImage
      .mockRejectedValueOnce(new Error('中断'))
      .mockResolvedValueOnce({ success: true, data: { url: '/c.webp' } });
    const save = vi.fn();
    const view = render(<ListingEditor draftKey={key} categories={[]} onSave={save} />);
    const input = view.container.querySelector('input[type=file]')!;
    fireEvent.change(input, {
      target: { files: [new File(['图片'], '拍摄.webp', { type: 'image/webp' })] },
    });
    const retry = await screen.findByRole('button', { name: '上传失败，重试' });
    fireEvent.click(screen.getByRole('button', { name: '立即发布' }));
    expect(screen.getByRole('alert')).toHaveTextContent('重试或移除');
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await waitFor(() =>
      expect(JSON.parse(sessionStorage.getItem(key)!).images).toEqual([
        '/a.webp',
        '/b.webp',
        '/c.webp',
      ]),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
