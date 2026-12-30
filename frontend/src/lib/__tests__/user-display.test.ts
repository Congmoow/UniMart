import { describe, expect, it } from 'vitest';
import { getDisplayAvatar, getUserAvatarUrl, getUserDisplayName } from '../user-display';

describe('getUserDisplayName', () => {
  it('prefers profile.name from backend responses', () => {
    expect(
      getUserDisplayName({
        studentId: '20230001',
        profile: {
          name: '寮犱笁',
        },
      }),
    ).toBe('寮犱笁');
  });

  it('falls back to top-level name when profile.name is absent', () => {
    expect(
      getUserDisplayName({
        studentId: '20230001',
        name: '闃垮紶',
      }),
    ).toBe('闃垮紶');
  });

  it('falls back to studentId and then default label', () => {
    expect(
      getUserDisplayName({
        studentId: '20230001',
      }),
    ).toBe('20230001');

    expect(getUserDisplayName({}, '鍚屽')).toBe('鍚屽');
  });
});

describe('getUserAvatarUrl', () => {
  it('falls back to nested profile.avatarUrl when top-level avatar fields are absent', () => {
    expect(
      getUserAvatarUrl({
        profile: {
          avatarUrl: '/uploads/avatars/new-avatar.png',
        },
      }),
    ).toBe('/uploads/avatars/new-avatar.png');
  });
});

describe('校园默认头像', () => {
  it('同一账号在不同页面使用固定的本地头像，默认图不参与资料保存', () => {
    const empty = { avatar: '  ', profile: { avatarUrl: '' } };
    const portrait = getDisplayAvatar(empty, 31);
    expect(portrait).toMatch(/avatar-[a-z]+\.webp/);
    expect(portrait).not.toContain('https://');
    expect(getDisplayAvatar(undefined, '31')).toBe(portrait);
    expect(getDisplayAvatar(null, 32)).not.toBe(portrait);
    expect(getUserAvatarUrl(empty)).toBeUndefined();
  });

  it('优先展示用户实际设置的头像', () => {
    expect(getDisplayAvatar({ avatar: '/me.png' }, 1)).toBe('/me.png');
    expect(getDisplayAvatar({ profile: { avatarUrl: '/profile.webp' } }, 1)).toBe('/profile.webp');
  });
});
