import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FileText, GraduationCap, MapPin, School, User, X, Camera } from 'lucide-react';
import { updateProfileSchema } from '@unimart/shared';
import { fileApi, userApi } from '../api';
import { mergeUpdatedProfile, type ProfileContainer } from '../lib/profile-update';

interface EditProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentProfile: {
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

interface ProfileFormData {
  name: string;
  studentId: string;
  major: string;
  grade: string;
  campus: string;
  bio: string;
  avatarUrl: string;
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
  const [formData, setFormData] = useState<ProfileFormData>({
    name: '',
    studentId: '',
    major: '',
    grade: '',
    campus: '',
    bio: '',
    avatarUrl: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  useEffect(() => {
    if (currentProfile && isOpen) {
      setFormData({
        name: currentProfile.name || readProfileValue(currentProfile, 'name') || '',
        studentId: currentProfile.studentId || readProfileValue(currentProfile, 'studentId') || '',
        major: currentProfile.major || readProfileValue(currentProfile, 'major') || '',
        grade: currentProfile.grade || readProfileValue(currentProfile, 'grade') || '',
        campus: currentProfile.campus || readProfileValue(currentProfile, 'campus') || '',
        bio: currentProfile.bio || readProfileValue(currentProfile, 'bio') || '',
        avatarUrl: currentProfile.avatarUrl || readProfileValue(currentProfile, 'avatarUrl') || '',
      });
    }
  }, [currentProfile, isOpen]);

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = event.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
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
        setFormData((prev) => ({ ...prev, avatarUrl: response.data.url }));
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
    setError('');

    const parsed = updateProfileSchema.safeParse({
      name: formData.name,
      studentId: formData.studentId.trim() || undefined,
      major: formData.major,
      grade: formData.grade,
      campus: formData.campus,
      bio: formData.bio,
      avatarUrl: formData.avatarUrl,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || '请检查个人资料输入');
      return;
    }

    setLoading(true);

    try {
      const response = await userApi.updateProfile(formData);
      if (response.success) {
        onSuccess?.(mergeUpdatedProfile(currentProfile, formData, response.data));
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
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[60] flex items-center justify-center p-4"
      >
        <div className="absolute inset-0 bg-ink/45 backdrop-blur-sm" onClick={onClose} />

        <motion.div
          initial={{ scale: 0.94, opacity: 0, y: 16 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.94, opacity: 0, y: 16 }}
          className="w-full max-w-2xl bg-surface border border-line rounded-3xl shadow-modal overflow-hidden relative z-10 max-h-[90vh] flex flex-col"
        >
          <div className="px-7 py-5 border-b border-line bg-canvas/70 flex items-center justify-between shrink-0">
            <div>
              <h3 className="text-lg font-bold text-ink">编辑个人信息</h3>
              <p className="text-ink-muted text-xs mt-0.5">
                完善校园名片，让交易对象更安心地了解你
              </p>
            </div>
            <button
              type="button"
              aria-label="关闭弹窗"
              onClick={onClose}
              className="w-9 h-9 flex items-center justify-center hover:bg-sand text-ink-secondary hover:text-ink rounded-full transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          <div className="p-7 overflow-y-auto">
            {error && (
              <div className="mb-4 px-3.5 py-2.5 bg-rose-50 border border-rose-200/80 text-rose-700 text-xs font-medium rounded-xl">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Avatar upload */}
              <div className="flex items-center gap-4 p-4 rounded-2xl bg-canvas border border-line">
                <div className="w-16 h-16 rounded-full overflow-hidden bg-sand border border-line flex items-center justify-center shrink-0">
                  {formData.avatarUrl ? (
                    <img
                      src={formData.avatarUrl}
                      alt="头像预览"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Camera size={20} className="text-ink-faint" />
                  )}
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-ink">自定义头像</p>
                  <div className="flex items-center gap-2.5">
                    <label className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-surface border border-line text-xs font-medium text-ink cursor-pointer hover:bg-sand transition-colors">
                      {uploadingAvatar ? '上传中...' : '选择图片'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleAvatarChange}
                        disabled={uploadingAvatar}
                      />
                    </label>
                    {formData.avatarUrl && (
                      <button
                        type="button"
                        className="text-xs text-ink-muted hover:text-rose-600 transition-colors"
                        onClick={() => setFormData((prev) => ({ ...prev, avatarUrl: '' }))}
                      >
                        清除
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-muted">建议使用正方形图片，大小不超过 2MB</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-ink-secondary ml-0.5 flex items-center gap-1.5">
                    <User size={13} /> 姓名
                  </label>
                  <input
                    type="text"
                    name="name"
                    value={formData.name}
                    onChange={handleInputChange}
                    placeholder="如：张三"
                    className="um-input px-4 py-2.5"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-ink-secondary ml-0.5 flex items-center gap-1.5">
                    <School size={13} /> 学号
                  </label>
                  <input
                    type="text"
                    name="studentId"
                    value={formData.studentId}
                    onChange={handleInputChange}
                    placeholder="如：2023b46037"
                    className="um-input px-4 py-2.5 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-ink-secondary ml-0.5 flex items-center gap-1.5">
                    <GraduationCap size={13} /> 专业
                  </label>
                  <input
                    type="text"
                    name="major"
                    value={formData.major}
                    onChange={handleInputChange}
                    placeholder="如：计算机科学与技术"
                    className="um-input px-4 py-2.5"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-ink-secondary ml-0.5 flex items-center gap-1.5">
                    <School size={13} /> 年级
                  </label>
                  <input
                    type="text"
                    name="grade"
                    value={formData.grade}
                    onChange={handleInputChange}
                    placeholder="如：2023级"
                    className="um-input px-4 py-2.5"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary ml-0.5 flex items-center gap-1.5">
                  <MapPin size={13} /> 校区
                </label>
                <input
                  type="text"
                  name="campus"
                  value={formData.campus}
                  onChange={handleInputChange}
                  placeholder="如：下沙校区 / 南浔校区"
                  className="um-input px-4 py-2.5"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary ml-0.5 flex items-center gap-1.5">
                  <FileText size={13} /> 个人简介
                </label>
                <textarea
                  name="bio"
                  value={formData.bio}
                  onChange={handleInputChange}
                  placeholder="介绍一下自己吧，让大家更了解你～"
                  rows={3}
                  className="um-input px-4 py-2.5 resize-none"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2.5 bg-sand hover:bg-slate-200/80 text-ink rounded-full text-sm font-medium transition-colors"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-2.5 bg-accent-500 hover:bg-accent-600 text-white rounded-full text-sm font-semibold transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {loading ? '保存中...' : '保存修改'}
                </button>
              </div>
            </form>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default EditProfileModal;
