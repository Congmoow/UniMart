import { getCampusAvatar } from './image-fallback';

type DisplayNameProfile = {
  name?: string | null;
  studentId?: string | null;
};

type DisplayNameSource =
  | {
      name?: string | null;
      username?: string | null;
      studentId?: string | null;
      profile?: DisplayNameProfile | null;
    }
  | null
  | undefined;

type AvatarProfile = {
  avatarUrl?: string | null;
  avatar?: string | null;
};

type AvatarSource =
  | {
      avatarUrl?: string | null;
      avatar?: string | null;
      profile?: AvatarProfile | null;
    }
  | null
  | undefined;

const normalizeValue = (value?: string | null): string | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

export function getUserDisplayName(source: DisplayNameSource, fallback = '同学'): string {
  return (
    normalizeValue(source?.profile?.name) ||
    normalizeValue(source?.name) ||
    normalizeValue(source?.profile?.studentId) ||
    normalizeValue(source?.studentId) ||
    normalizeValue(source?.username) ||
    fallback
  );
}

export function getUserAvatarUrl(source: AvatarSource, fallback?: string): string | undefined {
  return (
    normalizeValue(source?.avatarUrl) ||
    normalizeValue(source?.avatar) ||
    normalizeValue(source?.profile?.avatarUrl) ||
    normalizeValue(source?.profile?.avatar) ||
    fallback
  );
}

// 仅用于展示。编辑、保存头像时仍需区分用户是否真的上传过照片。
export function getDisplayAvatar(source: AvatarSource, id?: number | string): string {
  return getUserAvatarUrl(source) || getCampusAvatar(id);
}
