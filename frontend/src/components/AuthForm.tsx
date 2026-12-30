import { useId, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Info,
  Lock,
  User,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { loginSchema, registerSchema } from '@unimart/shared';
import { authApi } from '../api';
import { setAuthSession } from '../lib/auth';
import AuthWelcome from './AuthWelcome';

type Mode = 'login' | 'register' | 'forgot';
export default function AuthForm({
  onSuccess,
  modal = false,
}: {
  onSuccess: () => void;
  modal?: boolean;
}) {
  const [mode, setMode] = useState<Mode>('login');
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const id = useId();
  const isLogin = mode === 'login';
  const Heading = modal ? 'h2' : 'h1';
  const switchTo = (next: Mode) => {
    setMode(next);
    setVisible(false);
    setError('');
  };
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || mode === 'forgot') return;
    const data = new FormData(e.currentTarget);
    const fields = Object.fromEntries(data);
    const registration = registerSchema.safeParse({
      ...fields,
      phone: String(fields.phone || '').trim() || undefined,
      name: String(fields.name || '').trim() || undefined,
    });
    const credentials = loginSchema.safeParse(fields);
    const request = isLogin ? credentials : registration;
    if (!request.success) {
      setError(request.error.issues[0]?.message || '请检查输入内容');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const reply = isLogin
        ? await authApi.login(request.data)
        : await authApi.register(request.data);
      if (!reply.success || !reply.data?.token || !reply.data.user) {
        setError(reply.message || (isLogin ? '账号或密码错误' : '注册失败，请检查注册信息'));
        return;
      }
      setAuthSession(reply.data.token, reply.data.user);
      onSuccess();
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(
        msg ||
          (isLogin
            ? '登录失败，请核对账号、密码或网络。'
            : '注册失败，请检查学号或手机号是否已被使用。'),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auth-layout">
      <AuthWelcome mode={mode} modal={modal} />
      <div className="auth-form">
        {mode === 'forgot' ? (
          <>
            <button type="button" className="backlink" onClick={() => switchTo('login')}>
              <ArrowLeft size={16} />
              返回登录
            </button>
            <Heading>忘记密码？</Heading>
            <p className="hint mt-5">
              <Info size={18} />
              暂不支持未登录直接重置密码，请联系管理员。
            </p>
            <p className="field-note mt-4">请勿向他人提供密码或验证码。</p>
          </>
        ) : (
          <>
            <Heading>{isLogin ? '账号登录' : '创建账号'}</Heading>
            <p className="mt-1 text-sm text-ink-muted">
              {isLogin ? '使用学号或手机号继续' : '注册后即可发布闲置、与同学沟通。'}
            </p>
            <form
              key={mode}
              className="mt-6 grid gap-4"
              onSubmit={submit}
              onChange={() => setError('')}
            >
              {!isLogin && (
                <div>
                  <label htmlFor={id + 'name'} className="field-label">
                    姓名
                  </label>
                  <div className="auth-control">
                    <User size={17} />
                    <input
                      id={id + 'name'}
                      type="text"
                      name="name"
                      autoComplete="name"
                      placeholder="姓名（选填）"
                    />
                  </div>
                </div>
              )}
              <div>
                <label htmlFor={id + 'student'} className="field-label">
                  {isLogin ? '学号 / 手机号' : '学号'}
                </label>
                <div className="auth-control">
                  <User size={17} />
                  <input
                    id={id + 'student'}
                    name="studentId"
                    autoComplete="username"
                    type="text"
                    placeholder={isLogin ? '请输入学号或手机号' : '如：2023b46037'}
                  />
                </div>
              </div>
              {!isLogin && (
                <div>
                  <label htmlFor={id + 'phone'} className="field-label">
                    手机号
                  </label>
                  <div className="auth-control">
                    <Phone size={17} />
                    <input
                      id={id + 'phone'}
                      type="tel"
                      name="phone"
                      autoComplete="tel"
                      placeholder="选填，下单时可再填写"
                    />
                  </div>
                </div>
              )}
              <div>
                <div className="flex items-baseline justify-between">
                  <label htmlFor={id + 'pass'} className="field-label">
                    密码
                  </label>
                  {isLogin && (
                    <button
                      type="button"
                      disabled={busy}
                      className="text-xs font-medium text-accent-600"
                      onClick={() => switchTo('forgot')}
                    >
                      忘记密码？
                    </button>
                  )}
                </div>
                <div className="auth-control">
                  <Lock size={17} />
                  <input
                    id={id + 'pass'}
                    type={visible ? 'text' : 'password'}
                    autoComplete={isLogin ? 'current-password' : 'new-password'}
                    name="password"
                    placeholder="请输入密码"
                  />
                  <button
                    type="button"
                    aria-label={visible ? '隐藏密码' : '显示密码'}
                    aria-pressed={visible}
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
                {!isLogin && <p className="field-note">使用 6 至 100 位密码。</p>}
              </div>
              {error && (
                <div role="alert" className="hint error">
                  {error}
                </div>
              )}
              <button type="submit" className="action primary big mt-1" disabled={busy}>
                {busy ? '正在处理…' : isLogin ? '登录' : '立即注册'}
                <ArrowRight size={17} />
              </button>
            </form>
            <div className="mt-4 text-sm text-center text-ink-secondary">
              {isLogin ? '还没有账号？' : '已有账号？'}
              <button
                className="text-action ml-1"
                type="button"
                disabled={busy}
                onClick={() => switchTo(isLogin ? 'register' : 'login')}
              >
                {isLogin ? '去注册' : '去登录'}
              </button>
            </div>
          </>
        )}
        {!modal && (
          <p className="auth-foot">
            <ShieldCheck size={15} />
            面对面验货，确认后再付款
          </p>
        )}
      </div>
    </div>
  );
}
