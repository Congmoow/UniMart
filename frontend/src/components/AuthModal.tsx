import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  User,
  Lock,
  Mail,
  ArrowRight,
  X,
  KeyRound,
  ArrowLeft,
  Phone,
  ShieldCheck,
  MapPin,
  MessageCircle,
} from 'lucide-react';
import BrandLogo from './BrandLogo';
import { loginSchema, registerSchema } from '@unimart/shared';
import { authApi } from '../api';
import { setAuthSession } from '../lib/auth';
import happyStudent from '../assets/storyset-happy-student.svg';

type AuthMode = 'login' | 'register' | 'forgot';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: () => void;
}

interface FormData {
  name: string;
  password: string;
  phone: string;
  studentId: string;
  newPassword: string;
  confirmPassword: string;
}

// 登录 / 注册 / 忘记密码统一弹窗组件
const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, onLoginSuccess }) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [formData, setFormData] = useState<FormData>({
    name: '',
    password: '',
    phone: '',
    studentId: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  const isLogin = mode === 'login';
  const isForgot = mode === 'forgot';

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setError('');
    setSuccess('');
  };

  const switchMode = (newMode: AuthMode) => {
    setMode(newMode);
    setError('');
    setSuccess('');
    setFormData({
      name: '',
      password: '',
      phone: '',
      studentId: '',
      newPassword: '',
      confirmPassword: '',
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (isForgot) {
      setError('暂不支持未登录直接重置密码，请联系管理员，或先登录后在个人中心修改密码。');
      return;
    }

    // 与后端共用 @unimart/shared 中的同一份 Zod schema，保持校验规则一致
    if (isLogin) {
      const parsed = loginSchema.safeParse({
        studentId: formData.studentId,
        password: formData.password,
      });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message || '请检查表单填写');
        return;
      }

      setLoading(true);
      try {
        const res = await authApi.login({
          studentId: parsed.data.studentId,
          password: parsed.data.password,
        });
        if (res.success) {
          setAuthSession(res.data.token, res.data.user);
          onLoginSuccess();
          onClose();
        } else {
          setError('账号或密码错误');
        }
      } catch (err: any) {
        handleRequestError(err);
      } finally {
        setLoading(false);
      }
      return;
    }

    const parsed = registerSchema.safeParse({
      studentId: formData.studentId,
      password: formData.password,
      phone: formData.phone.trim() || undefined,
      name: formData.name.trim() || undefined,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || '请检查表单填写');
      return;
    }

    setLoading(true);
    try {
      const res = await authApi.register({
        studentId: parsed.data.studentId,
        password: parsed.data.password,
        phone: parsed.data.phone,
        name: parsed.data.name,
      });
      if (res.success) {
        setAuthSession(res.data.token, res.data.user);
        onLoginSuccess();
        onClose();
      } else {
        setError('注册信息有误，学号或手机号可能已被注册');
      }
    } catch (err: any) {
      handleRequestError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleRequestError = (err: any) => {
    try {
      const status = err.response?.status;
      const errorMessage = err.response?.data?.message || err.message;

      if (isLogin) {
        if (status === 400 || status === 401) {
          setError(errorMessage || '账号或密码错误');
        } else {
          setError(errorMessage || '登录失败，请稍后重试');
        }
      } else {
        if (status === 400) {
          setError(errorMessage || '注册信息有误，学号或手机号可能已被注册');
        } else {
          setError(errorMessage || '注册失败，请稍后重试');
        }
      }
    } catch {
      setError('请求失败，请稍后重试');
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
          className="w-full max-w-4xl bg-accent-600 rounded-3xl shadow-modal overflow-hidden flex flex-col md:flex-row relative z-10"
        >
          <button
            type="button"
            aria-label="关闭弹窗"
            onClick={onClose}
            className="absolute top-4 right-4 z-20 w-9 h-9 flex items-center justify-center bg-canvas hover:bg-sand text-ink-secondary hover:text-ink rounded-full border border-line transition-colors"
          >
            <X size={18} />
          </button>

          {/* Left Modern Campus Blue Illustration Panel */}
          <div className="md:w-[45%] bg-gradient-to-br from-accent-600 via-accent-500 to-campus-500 p-8 md:p-9 text-white flex flex-col justify-between relative overflow-hidden min-h-[280px] md:min-h-[520px]">
            <div className="absolute -top-20 -right-20 w-64 h-64 rounded-full bg-white/10 blur-2xl pointer-events-none" />
            <div className="absolute -bottom-20 -left-16 w-56 h-56 rounded-full bg-white/10 blur-2xl pointer-events-none" />

            <div className="relative z-10 flex items-center gap-2.5">
              <BrandLogo size={36} variant="glass" />
              <span className="text-lg font-bold tracking-tight">UniMart</span>
            </div>

            <div className="relative z-10 flex-1 flex items-center justify-center py-3">
              <motion.div
                initial={{ opacity: 0.9, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.4, ease: 'easeOut' }}
                className="w-full max-w-[300px]"
              >
                <img
                  src={happyStudent}
                  alt="校园快乐学生插画"
                  className="w-full h-auto drop-shadow-xl"
                />
              </motion.div>
            </div>

            <div className="relative z-10 space-y-2">
              <motion.h2
                key={mode}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
                className="text-2xl font-bold leading-snug tracking-tight"
              >
                {isForgot ? '找回你的账号' : isLogin ? '欢迎回来，同学！' : '加入校园集市'}
              </motion.h2>
              <motion.p
                key={`${mode}-desc`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3, delay: 0.05 }}
                className="text-accent-100 text-sm leading-relaxed"
              >
                {isForgot
                  ? '当前暂不支持未登录自助重置密码。'
                  : isLogin
                    ? '登录你的校园账号，发现闲置好物'
                    : '一分钟完成认证，开启交易之旅'}
              </motion.p>
              <div className="hidden md:flex flex-wrap gap-2 pt-2 text-xs text-white/90">
                <span className="inline-flex items-center gap-1 bg-white/15 px-2.5 py-1 rounded-full backdrop-blur-sm">
                  <ShieldCheck size={12} /> 实名认证
                </span>
                <span className="inline-flex items-center gap-1 bg-white/15 px-2.5 py-1 rounded-full backdrop-blur-sm">
                  <MapPin size={12} /> 校内自提
                </span>
                <span className="inline-flex items-center gap-1 bg-white/15 px-2.5 py-1 rounded-full backdrop-blur-sm">
                  <MessageCircle size={12} /> 即时直聊
                </span>
              </div>
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="md:w-[56%] p-7 sm:p-10 md:p-12 bg-surface">
            <div className="h-full flex flex-col justify-center">
              {isForgot && (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex items-center gap-1.5 text-ink-secondary hover:text-ink text-xs font-medium mb-4 transition-colors w-fit"
                >
                  <ArrowLeft size={15} />
                  返回登录
                </button>
              )}

              <h3 className="text-2xl font-bold text-ink tracking-tight mb-1">
                {isForgot ? '重置密码' : isLogin ? '账号登录' : '创建账号'}
              </h3>
              <p className="text-ink-muted text-sm mb-7">
                {isForgot
                  ? '请先联系管理员，或登录后在个人中心修改密码。'
                  : isLogin
                    ? '使用学号或手机号登录 UniMart'
                    : '请填写真实校园信息以方便交易联系'}
              </p>

              {error && (
                <div className="mb-4 px-3.5 py-2.5 bg-rose-50 border border-rose-200/80 text-rose-700 text-xs font-medium rounded-xl">
                  {error}
                </div>
              )}

              {success && (
                <div className="mb-4 px-3.5 py-2.5 bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-xs font-medium rounded-xl">
                  {success}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'register' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-ink-secondary ml-0.5">姓名</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-faint">
                        <User size={16} />
                      </div>
                      <input
                        type="text"
                        name="name"
                        value={formData.name}
                        onChange={handleInputChange}
                        placeholder="请输入真实姓名"
                        className="um-input pl-10 pr-4 py-2.5"
                      />
                    </div>
                  </div>
                )}

                {isLogin ? (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-ink-secondary ml-0.5">
                      学号 / 手机号
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-faint">
                        <Mail size={16} />
                      </div>
                      <input
                        type="text"
                        name="studentId"
                        value={formData.studentId}
                        onChange={handleInputChange}
                        placeholder="请输入学号或手机号"
                        className="um-input pl-10 pr-4 py-2.5"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-ink-secondary ml-0.5">学号</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-faint">
                        <Mail size={16} />
                      </div>
                      <input
                        type="text"
                        name="studentId"
                        value={formData.studentId}
                        onChange={handleInputChange}
                        placeholder={isForgot ? '请输入注册时的学号' : '如：2023b46037'}
                        className="um-input pl-10 pr-4 py-2.5"
                      />
                    </div>
                  </div>
                )}

                {(mode === 'register' || isForgot) && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-ink-secondary ml-0.5">手机号</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-faint">
                        <Phone size={16} />
                      </div>
                      <input
                        type="text"
                        name="phone"
                        value={formData.phone}
                        onChange={handleInputChange}
                        placeholder={isForgot ? '请输入注册时的手机号' : '用于接收通知'}
                        className="um-input pl-10 pr-4 py-2.5"
                      />
                    </div>
                  </div>
                )}

                {!isForgot && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-ink-secondary ml-0.5">密码</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-faint">
                        <Lock size={16} />
                      </div>
                      <input
                        type="password"
                        name="password"
                        value={formData.password}
                        onChange={handleInputChange}
                        placeholder="请输入密码"
                        className="um-input pl-10 pr-4 py-2.5"
                      />
                    </div>
                  </div>
                )}

                {isForgot && (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-ink-secondary ml-0.5">
                        新密码
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-faint">
                          <KeyRound size={16} />
                        </div>
                        <input
                          type="password"
                          name="newPassword"
                          value={formData.newPassword}
                          onChange={handleInputChange}
                          placeholder="请输入新密码（至少6位）"
                          className="um-input pl-10 pr-4 py-2.5"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-ink-secondary ml-0.5">
                        确认新密码
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-faint">
                          <Lock size={16} />
                        </div>
                        <input
                          type="password"
                          name="confirmPassword"
                          value={formData.confirmPassword}
                          onChange={handleInputChange}
                          placeholder="请再次输入新密码"
                          className="um-input pl-10 pr-4 py-2.5"
                        />
                      </div>
                    </div>
                  </>
                )}

                {isLogin && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs text-ink-secondary hover:text-accent-600 font-medium transition-colors"
                    >
                      忘记密码？
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || !!success}
                  className="w-full py-3 bg-accent-500 hover:bg-accent-600 text-white rounded-full text-sm font-semibold shadow-sm transition-all active:scale-[0.98] flex items-center justify-center gap-2 mt-3 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {loading ? '处理中...' : isForgot ? '重置密码' : isLogin ? '登录' : '立即注册'}
                  {!loading && <ArrowRight size={16} />}
                </button>
              </form>

              {!isForgot && (
                <div className="mt-7 text-center">
                  <p className="text-sm text-ink-muted">
                    {isLogin ? '还没有账号？' : '已有账号？'}
                    <button
                      type="button"
                      onClick={() => switchMode(isLogin ? 'register' : 'login')}
                      className="ml-1.5 text-ink font-semibold hover:text-accent-600 underline underline-offset-4 focus:outline-none transition-colors"
                    >
                      {isLogin ? '去注册' : '去登录'}
                    </button>
                  </p>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default AuthModal;
