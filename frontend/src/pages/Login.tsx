import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  User,
  Lock,
  Mail,
  Phone,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  MapPin,
  MessageCircle,
} from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { loginSchema, registerSchema } from '@unimart/shared';
import { authApi } from '../api';
import { setAuthSession } from '../lib/auth';
import happyStudent from '../assets/storyset-happy-student.svg';

const Login: React.FC = () => {
  const [isLogin, setIsLogin] = useState<boolean>(true);
  const [name, setName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = (location.state as { from?: string } | null)?.from || '/';

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');

    if (isLogin) {
      const parsed = loginSchema.safeParse({ studentId, password });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message || '请检查账号与密码');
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
          navigate(redirectTo, { replace: true });
        } else {
          setError('账号或密码错误');
        }
      } catch (err: any) {
        setError(err?.response?.data?.message || '登录失败，请稍后重试');
      } finally {
        setLoading(false);
      }
      return;
    }

    const parsed = registerSchema.safeParse({
      studentId,
      password,
      phone: phone.trim() || undefined,
      name: name.trim() || undefined,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || '请检查注册信息');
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
        navigate(redirectTo, { replace: true });
      } else {
        setError('注册失败，请检查学号或手机号是否已被使用');
      }
    } catch (err: any) {
      setError(err?.response?.data?.message || '注册失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-canvas editorial-grid relative overflow-hidden flex items-start md:items-center justify-center p-3 sm:p-6">
      <div className="absolute -top-32 right-1/4 w-[520px] h-[520px] rounded-full bg-accent-200/35 blur-3xl pointer-events-none" />

      <div className="w-full max-w-4xl relative z-10">
        <div className="mb-3 sm:mb-5">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm text-ink-secondary hover:text-ink transition-colors"
          >
            <ArrowLeft size={15} />
            返回首页
          </Link>
        </div>

        <div className="bg-accent-600 rounded-2xl md:rounded-3xl shadow-modal overflow-hidden flex flex-col md:flex-row">
          {/* Left Modern Campus Blue Panel with Happy Student SVG */}
          <div className="md:w-[45%] bg-gradient-to-br from-accent-600 via-accent-500 to-campus-500 p-5 sm:p-7 md:p-9 text-white flex flex-col justify-between relative overflow-hidden min-h-[168px] md:min-h-[540px]">
            <div className="absolute -top-20 -right-20 w-64 h-64 bg-white/10 rounded-full blur-2xl pointer-events-none" />
            <div className="absolute -bottom-20 -left-16 w-56 h-56 bg-white/10 rounded-full blur-2xl pointer-events-none" />

            <Link to="/" className="relative z-10 inline-flex items-center gap-2.5 w-fit">
              <BrandLogo size={32} variant="glass" />
              <span className="text-lg font-bold tracking-tight">UniMart</span>
            </Link>

            <div className="relative z-10 hidden flex-1 items-center justify-center py-3 md:flex">
              <motion.div
                initial={{ opacity: 0.9, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.35, ease: 'easeOut' }}
                className="w-full max-w-[300px]"
              >
                <img
                  src={happyStudent}
                  alt="校园快乐学生插画"
                  className="w-full h-auto drop-shadow-xl"
                />
              </motion.div>
            </div>

            <div className="relative z-10 space-y-2.5">
              <motion.h2
                key={isLogin ? 'login-title' : 'register-title'}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
                className="text-lg font-bold leading-snug tracking-tight md:text-2xl"
              >
                {isLogin ? '欢迎回到 UniMart' : '开启你的校园流转之旅'}
              </motion.h2>
              <p className="max-w-md text-xs leading-relaxed text-accent-100 md:text-sm">
                {isLogin
                  ? '使用本校学号登录，逛逛同学们刚刚发布的教材、数码与生活好物。'
                  : '一分钟完成学号注册，发布闲置、收藏好物并与同学实时沟通。'}
              </p>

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
          <div className="md:w-[55%] bg-surface p-5 sm:p-8 md:p-11">
            <AnimatePresence mode="wait">
              <motion.div
                key={isLogin ? 'login' : 'register'}
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={{ duration: 0.25 }}
                className="h-full flex flex-col justify-center"
              >
                <h1 className="mb-1 text-xl font-bold tracking-tight text-ink sm:text-2xl">
                  {isLogin ? '账号登录' : '创建账号'}
                </h1>
                <p className="mb-4 text-sm text-ink-muted sm:mb-7">
                  {isLogin ? '请输入学号或手机号继续' : '请填写校园信息完成注册'}
                </p>

                {error && (
                  <div className="mb-4 px-3.5 py-2.5 bg-rose-50 border border-rose-200/80 text-rose-700 text-xs font-medium rounded-xl">
                    {error}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-3.5 sm:space-y-4">
                  {!isLogin && (
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-ink-secondary ml-0.5">姓名</label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-faint">
                          <User size={16} />
                        </div>
                        <input
                          type="text"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="真实姓名（选填）"
                          className="um-input pl-10 pr-4 py-2.5"
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-ink-secondary ml-0.5">
                      {isLogin ? '学号 / 手机号' : '学号'}
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-faint">
                        <Mail size={16} />
                      </div>
                      <input
                        type="text"
                        value={studentId}
                        onChange={(e) => setStudentId(e.target.value)}
                        placeholder={isLogin ? '请输入学号或手机号' : '如：2023b46037'}
                        className="um-input pl-10 pr-4 py-2.5"
                      />
                    </div>
                  </div>

                  {!isLogin && (
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-ink-secondary ml-0.5">
                        手机号
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-faint">
                          <Phone size={16} />
                        </div>
                        <input
                          type="text"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="用于接收交易通知（选填）"
                          className="um-input pl-10 pr-4 py-2.5"
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-ink-secondary ml-0.5">密码</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-faint">
                        <Lock size={16} />
                      </div>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="请输入密码"
                        className="um-input pl-10 pr-4 py-2.5"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 py-3 text-sm font-semibold text-white shadow-sm transition-all hover:bg-accent-600 active:scale-[0.98] disabled:opacity-60"
                  >
                    {loading ? '处理中...' : isLogin ? '登录' : '立即注册'}
                    {!loading && <ArrowRight size={16} />}
                  </button>
                </form>

                <div className="mt-5 text-center sm:mt-7">
                  <p className="text-sm text-ink-muted">
                    {isLogin ? '还没有账号？' : '已有账号？'}
                    <button
                      type="button"
                      onClick={() => {
                        setIsLogin(!isLogin);
                        setError('');
                      }}
                      className="ml-1.5 text-ink font-semibold hover:text-accent-600 underline underline-offset-4 focus:outline-none transition-colors"
                    >
                      {isLogin ? '去注册' : '去登录'}
                    </button>
                  </p>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;
