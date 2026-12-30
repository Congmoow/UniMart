import React, { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { Modal } from './Surface';
import { getDisplayAvatar } from '../lib/user-display';
import { handleAvatarError } from '../lib/image-fallback';
import { updateProfileSchema } from '@unimart/shared';
import { fileApi, userApi } from '../api';
import { mergeUpdatedProfile, type ProfileContainer } from '../lib/profile-update';

interface EditProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentProfile: {
    id?: number;
    name?: string;
    studentId?: string;
    major?: string;
    grade?: string;
    campus?: string;
    bio?: string;
    avatarUrl?: string;
    profile?: {
      name?: string;
      studentId?: string;
      major?: string;
      grade?: string;
      campus?: string;
      bio?: string;
      avatarUrl?: string;
    };
  } | null;
  onSuccess?: (data: ProfileContainer) => void;
}

interface ProfileTextFields {
  name: string;
  studentId: string;
  major: string;
  grade: string;
  campus: string;
  bio: string;
}

type NestedProfile = NonNullable<NonNullable<EditProfileModalProps['currentProfile']>['profile']>;

const readProfileValue = (
  currentProfile: EditProfileModalProps['currentProfile'],
  key: keyof NestedProfile,
) => {
  return currentProfile?.profile?.[key];
};

const EditProfileModal: React.FC<EditProfileModalProps> = ({
  isOpen,
  onClose,
  currentProfile,
  onSuccess,
}) => {
  // 头像仅来自既有资料或上传响应，文本控件不能指定其写入位置。
  const [avatarUrl, setAvatarUrl] = useState('');
  const [formData, setFormData] = useState<ProfileTextFields>({
    name: '',
    studentId: '',
    major: '',
    grade: '',
    campus: '',
    bio: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  useEffect(() => {
    if (currentProfile && isOpen) {
      setError('');
      setFormData({
        name: currentProfile.name || readProfileValue(currentProfile, 'name') || '',
        studentId: currentProfile.studentId || readProfileValue(currentProfile, 'studentId') || '',
        major: currentProfile.major || readProfileValue(currentProfile, 'major') || '',
        grade: currentProfile.grade || readProfileValue(currentProfile, 'grade') || '',
        campus: currentProfile.campus || readProfileValue(currentProfile, 'campus') || '',
        bio: currentProfile.bio || readProfileValue(currentProfile, 'bio') || '',
      });
      setAvatarUrl(currentProfile.avatarUrl || readProfileValue(currentProfile, 'avatarUrl') || '');
    }
  }, [currentProfile, isOpen]);

  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (isOpen && error) errorRef.current?.focus();
  }, [isOpen, error]);

  const changeText = (key: keyof ProfileTextFields, value: string) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
    setError('');
  };

  const handleAvatarChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setError('');
    setUploadingAvatar(true);

    try {
      const response = await fileApi.uploadImage(file, 'avatar');
      if (response.success && response.data?.url) {
        setAvatarUrl(response.data.url);
      } else {
        setError(response.message || '头像上传失败，请稍后重试');
      }
    } catch {
      setError('头像上传失败，请稍后重试');
    } finally {
      setUploadingAvatar(false);
      event.target.value = '';
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading || uploadingAvatar) return;
    setError('');

    const parsed = updateProfileSchema.safeParse({
      name: formData.name,
      studentId: formData.studentId.trim() || undefined,
      major: formData.major,
      grade: formData.grade,
      campus: formData.campus,
      bio: formData.bio,
      avatarUrl,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || '请检查个人资料输入');
      return;
    }

    setLoading(true);

    try {
      const response = await userApi.updateProfile(parsed.data);
      if (response.success) {
        onSuccess?.(mergeUpdatedProfile(currentProfile, parsed.data, response.data));
        onClose();
      } else {
        setError(response.message || '更新失败');
      }
    } catch {
      setError('更新失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      title="编辑个人信息"
      wide
      onClose={onClose}
      locked={loading || uploadingAvatar}
      footer={
        <>
          <button
            type="button"
            className="action"
            onClick={onClose}
            disabled={loading || uploadingAvatar}
          >
            取消
          </button>
          <button
            type="submit"
            form="profile-editor"
            className="action primary"
            disabled={loading || uploadingAvatar}
          >
            {loading ? '保存中…' : '保存修改'}
          </button>
        </>
      }
    >
      <form id="profile-editor" onSubmit={handleSubmit} className="grid gap-5">
        <div className="flex gap-5 items-center">
          <img
            src={getDisplayAvatar({ avatarUrl }, currentProfile?.id)}
            className="size-20 object-cover rounded-full"
            onError={handleAvatarError}
            alt="头像预览"
          />
          <div>
            <label className="action small cursor-pointer focus-within:ring-2">
              <Camera size={16} />
              {uploadingAvatar ? '上传中…' : '更换头像'}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={uploadingAvatar || loading}
                onChange={handleAvatarChange}
              />
            </label>
            <p className="field-note">建议使用正方形照片。</p>
          </div>
        </div>
        <div className="contact-grid">
          {(
            [
              ['name', '姓名'],
              ['studentId', '学号'],
              ['major', '专业'],
              ['grade', '年级'],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              <span className="field-label">{label}</span>
              <input
                className="um-input"
                placeholder={'填写' + label}
                value={formData[key]}
                name={key}
                onChange={(event) => changeText(key, event.currentTarget.value)}
              />
            </label>
          ))}
        </div>
        <label>
          <span className="field-label">校区</span>
          <input
            list="profile-campuses"
            className="um-input"
            value={formData.campus}
            name="campus"
            onChange={(event) => changeText('campus', event.currentTarget.value)}
            placeholder="选择或输入所在校区"
          />
        </label>
        <datalist id="profile-campuses">
          <option value="下沙校区" />
          <option value="南浔校区" />
        </datalist>
        <label>
          <span className="field-label">
            个人简介 <small className="ml-auto text-ink-muted">{formData.bio.length} / 500</small>
          </span>
          <textarea
            rows={4}
            className="um-input"
            placeholder="介绍一下自己，或写下方便面交的时间"
            maxLength={500}
            value={formData.bio}
            name="bio"
            onChange={(event) => changeText('bio', event.currentTarget.value)}
          />
        </label>
        <p className="field-note">姓名、头像和简介将展示给其他同学，请勿填写私人联系方式。</p>
        {error && (
          <p ref={errorRef} className="hint error" role="alert" tabIndex={-1}>
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
};
export default EditProfileModal;
