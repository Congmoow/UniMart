import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import EditProfileModal from '../EditProfileModal';

const api = vi.hoisted(() => ({
  userApi: { updateProfile: vi.fn() },
  fileApi: { uploadImage: vi.fn() },
}));
vi.mock('../../api', () => api);

describe('EditProfileModal', () => {
  it('文本字段由组件指定，不能改变头像的预览与提交值', async () => {
    const onSuccess = vi.fn();
    api.userApi.updateProfile.mockResolvedValueOnce({ success: true, data: {} });
    const avatarUrl = '/uploads/avatars/original.png';
    render(
      <EditProfileModal
        isOpen
        onClose={vi.fn()}
        onSuccess={onSuccess}
        currentProfile={{ id: 1, name: '原名', avatarUrl }}
      />,
    );
    const displayName = screen.getByLabelText('姓名');
    displayName.setAttribute('name', 'avatarUrl');
    fireEvent.change(displayName, { target: { value: '林同学' } });
    expect(screen.getByAltText('头像预览')).toHaveAttribute('src', avatarUrl);
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(
        expect.objectContaining({ name: '林同学', avatarUrl }),
      ),
    );
    expect(api.userApi.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ name: '林同学', avatarUrl }),
    );
  });

  it('上传头像后编辑简介，顶层和嵌套资料都保留新头像', async () => {
    const avatarUrl = '/uploads/avatars/updated.webp';
    const onSuccess = vi.fn();
    api.fileApi.uploadImage.mockResolvedValueOnce({ success: true, data: { url: avatarUrl } });
    api.userApi.updateProfile.mockResolvedValueOnce({ success: true, data: {} });
    render(
      <EditProfileModal
        isOpen
        onClose={vi.fn()}
        onSuccess={onSuccess}
        currentProfile={{ id: 2, profile: { avatarUrl: '/uploads/avatars/old.webp' } }}
      />,
    );
    fireEvent.change(screen.getByLabelText('更换头像'), {
      target: { files: [new File(['头像'], 'photo.webp', { type: 'image/webp' })] },
    });
    await waitFor(() => expect(screen.getByAltText('头像预览')).toHaveAttribute('src', avatarUrl));
    fireEvent.change(screen.getByLabelText(/个人简介/), { target: { value: '欢迎面交' } });
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(
        expect.objectContaining({
          avatarUrl,
          profile: expect.objectContaining({ bio: '欢迎面交', avatarUrl }),
        }),
      ),
    );
  });

  it('prefills editable fields from nested profile data', async () => {
    render(
      <EditProfileModal
        isOpen
        onClose={vi.fn()}
        currentProfile={
          {
            name: 'Seller',
            studentId: '20230002',
            profile: {
              major: 'Software Engineering',
              grade: '2023',
              campus: 'Zijingang',
              bio: 'Seller bio',
              avatarUrl: '/uploads/avatar.png',
            },
          } as any
        }
      />,
    );

    expect(screen.getByDisplayValue('Software Engineering')).toBeInTheDocument();
    expect(screen.getByDisplayValue('2023')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Zijingang')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Seller bio')).toBeInTheDocument();
  });
});
