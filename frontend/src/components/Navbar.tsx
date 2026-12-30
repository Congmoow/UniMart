import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  ChevronRight,
  CircleUserRound,
  Heart,
  Home,
  LogOut,
  Menu,
  MessageCircle,
  Package,
  Plus,
  ReceiptText,
  Search,
  Shield,
  Store,
  X,
} from 'lucide-react';
import type { ChatSessionWithDetails } from '@unimart/shared';
import { chatApi } from '../api';
import { logout, useAuthSession } from '../lib/auth';
import { getDisplayAvatar, getUserDisplayName } from '../lib/user-display';
import { handleAvatarError } from '../lib/image-fallback';
import { relativeTime } from '../lib/product-display';
import { notify } from '../lib/notify';
import AuthModal from './AuthModal';
import BrandLogo from './BrandLogo';

type Panel = 'mobile' | 'account' | 'messages' | 'search' | null;
export default function Navbar() {
  const { user, status } = useAuthSession();
  const authed = status === 'authenticated' && !!user;
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [panel, setPanel] = useState<Panel>(null);
  const [login, setLogin] = useState(false);
  const [sessions, setSessions] = useState<ChatSessionWithDetails[]>([]);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const nav = useRef<HTMLElement>(null);
  const home = pathname === '/';
  const market = pathname === '/market' || pathname === '/search';
  const mobileNav = home || market || pathname.startsWith('/my-') || pathname.startsWith('/user/');
  const total = sessions.reduce((n, s) => n + (s.unreadCount || 0), 0);
  const mine = user ? '/user/' + user.id : '/login';
  const display = getUserDisplayName(user, '个人主页');
  const avatar = getDisplayAvatar(user, user?.id);
  const account = [
    { to: mine, name: '个人主页', icon: CircleUserRound },
    { to: '/my-products', name: '我的发布', icon: Package },
    { to: '/my-favorites', name: '我的收藏', icon: Heart },
    { to: '/my-orders', name: '我的订单', icon: ReceiptText },
    { to: '/chat', name: '消息中心', icon: MessageCircle },
    ...(user?.role === 'ADMIN' ? [{ to: '/admin', name: '管理后台', icon: Shield }] : []),
  ];

  useEffect(() => {
    let stale = false;
    setSessions([]);
    setFailed(false);
    if (authed)
      void chatApi
        .getList()
        .then((res) => {
          if (stale) return;
          if (res.success) setSessions(res.data ?? []);
          else setFailed(true);
        })
        .catch(() => {
          if (!stale) setFailed(true);
        });
    return () => {
      stale = true;
    };
  }, [authed, user?.id, reload]);
  useEffect(() => {
    if (!panel) return;
    const dismiss = (e: PointerEvent) => {
      if (!nav.current?.contains(e.target as Node)) setPanel(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPanel(null);
        nav.current?.querySelector<HTMLElement>('[aria-expanded=true]')?.focus();
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [panel]);
  useEffect(() => {
    setPanel(null);
  }, [pathname]);
  const needLogin = () => {
    setPanel(null);
    setLogin(true);
  };
  const readAll = async () => {
    try {
      const replies = await Promise.all(
        sessions.filter((x) => x.unreadCount).map((x) => chatApi.markAsRead(x.id)),
      );
      if (replies.some((r) => !r.success)) throw Error();
      setSessions((old) => old.map((x) => ({ ...x, unreadCount: 0 })));
    } catch {
      notify.error('部分消息未能标为已读');
      setReload((x) => x + 1);
    }
  };
  const search = (
    <form
      role="search"
      className="nav-search"
      onSubmit={(e) => {
        e.preventDefault();
        const value = String(new FormData(e.currentTarget).get('q') ?? '').trim();
        if (!value) return;
        setPanel(null);
        navigate('/search?q=' + encodeURIComponent(value));
      }}
    >
      <Search size={18} aria-hidden />
      <input
        name="q"
        type="search"
        defaultValue=""
        placeholder="搜索教材、数码、生活好物..."
        aria-label="搜索商品"
      />
    </form>
  );
  const hasLocalSearch = home || pathname === '/search';
  return (
    <>
      <a className="skip-main" href="#page-body">
        跳至主要内容
      </a>
      <nav
        ref={nav}
        aria-label="主导航"
        className="site-nav"
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setPanel(null);
        }}
      >
        <div className="nav-row">
          <Link className="wordmark" to="/" aria-label="UniMart">
            <BrandLogo size={38} />
            <span>
              Uni<b>Mart</b>
            </span>
          </Link>
          <div className="nav-tabs">
            <Link to="/" aria-current={home ? 'page' : undefined}>
              首页
            </Link>
            <Link to="/market" aria-current={market ? 'page' : undefined}>
              逛集市
            </Link>
          </div>
          {!hasLocalSearch && <div className="nav-desktop-search">{search}</div>}
          <div className="nav-actions">
            {!hasLocalSearch && (
              <button
                type="button"
                className="nav-compact round-action"
                aria-label="搜索"
                aria-expanded={panel === 'search'}
                onClick={() => setPanel(panel === 'search' ? null : 'search')}
              >
                <Search size={20} />
              </button>
            )}
            <button
              type="button"
              aria-label="消息通知"
              aria-expanded={panel === 'messages'}
              className="round-action relative"
              onClick={() =>
                authed ? setPanel(panel === 'messages' ? null : 'messages') : needLogin()
              }
            >
              <Bell size={20} />
              {total > 0 && <span className="count-dot">{total > 99 ? '99+' : total}</span>}
            </button>
            <div
              className="nav-user"
              onMouseEnter={() => {
                if (authed && window.matchMedia?.('(hover:hover)').matches) setPanel('account');
              }}
              onMouseLeave={() => {
                if (window.matchMedia?.('(hover:hover)').matches)
                  setPanel((v) => (v === 'account' ? null : v));
              }}
            >
              {authed ? (
                <button
                  className="nav-avatar"
                  aria-label="账户菜单"
                  aria-expanded={panel === 'account'}
                  type="button"
                  onClick={() => setPanel('account')}
                >
                  <img src={avatar} alt="" onError={handleAvatarError} />
                  <ChevronDown size={15} />
                </button>
              ) : (
                <button className="action nav-signin" onClick={needLogin} type="button">
                  登录
                </button>
              )}
              {authed && (
                <div className="account-flyout" hidden={panel !== 'account'}>
                  <div className="nav-pop">
                    <div className="flex items-center gap-3 border-b border-line p-3 mb-1">
                      <img
                        src={avatar}
                        onError={handleAvatarError}
                        alt=""
                        className="size-11 rounded-full object-cover"
                      />
                      <div className="min-w-0">
                        <strong className="block truncate">{display}</strong>
                        <span className="text-xs text-ink-muted">
                          {user.profile?.campus || '校园集市'}
                        </span>
                      </div>
                    </div>
                    {account.map(({ to, name, icon: Icon }) => (
                      <Link key={to} to={to} onClick={() => setPanel(null)}>
                        <Icon size={17} />
                        {name}
                        <ChevronRight size={14} className="ml-auto" />
                      </Link>
                    ))}
                    <button
                      type="button"
                      className="logout"
                      onClick={async () => {
                        setPanel(null);
                        await logout();
                        navigate('/');
                      }}
                    >
                      <LogOut size={17} />
                      退出登录
                    </button>
                  </div>
                </div>
              )}
            </div>
            <Link to="/publish" className="action primary nav-post">
              <Plus size={18} strokeWidth={2.5} />
              发布闲置
            </Link>
            <button
              className="nav-compact round-action"
              aria-label={panel === 'mobile' ? '收起菜单' : '打开菜单'}
              type="button"
              aria-expanded={panel === 'mobile'}
              onClick={() => setPanel(panel === 'mobile' ? null : 'mobile')}
            >
              {panel === 'mobile' ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
          {panel === 'search' && <div className="mobile-finder">{search}</div>}
          {panel === 'mobile' && (
            <div className="nav-pop mobile-menu">
              <Link to="/" onClick={() => setPanel(null)}>
                <Home size={17} />
                首页
              </Link>
              <Link to="/market">
                <Store size={17} />
                逛集市
              </Link>
              <Link to="/publish">
                <Plus size={17} />
                发布闲置
              </Link>
              {authed ? (
                <>
                  {account.map(({ to, name, icon: Icon }) => (
                    <Link key={to} to={to} onClick={() => setPanel(null)}>
                      <Icon size={17} />
                      {name}
                    </Link>
                  ))}
                  <button
                    type="button"
                    className="logout"
                    onClick={async () => {
                      setPanel(null);
                      await logout();
                      navigate('/');
                    }}
                  >
                    <LogOut size={17} />
                    退出登录
                  </button>
                </>
              ) : (
                <button onClick={needLogin}>
                  <CircleUserRound size={18} />
                  登录 / 注册
                </button>
              )}
            </div>
          )}
          {panel === 'messages' && (
            <div className="nav-pop messages-pop">
              <div className="flex items-center justify-between px-3 py-2">
                <strong>消息通知</strong>
                {total > 0 && (
                  <button className="text-action" onClick={readAll}>
                    全部已读
                  </button>
                )}
              </div>
              {failed ? (
                <button type="button" onClick={() => setReload((x) => x + 1)}>
                  消息加载失败，点此重试
                </button>
              ) : sessions.length === 0 ? (
                <p className="py-7 text-center text-sm text-ink-muted">暂时没有消息</p>
              ) : (
                sessions.slice(0, 5).map((s) => (
                  <Link to={`/chat?sessionId=${s.id}`} key={s.id} onClick={() => setPanel(null)}>
                    <img
                      src={getDisplayAvatar({ avatar: s.partnerAvatar }, s.partnerId)}
                      onError={handleAvatarError}
                      alt=""
                      className="size-10 rounded-full object-cover"
                    />
                    <span className="min-w-0 flex-1">
                      <b className="block truncate">{s.partnerName || '同学'}</b>
                      <span className="block truncate text-xs text-ink-muted">
                        {s.lastMessage?.type === 'SYSTEM'
                          ? '订单动态'
                          : s.lastMessage?.type === 'IMAGE'
                            ? '[图片]'
                            : s.lastMessage?.content || s.productTitle || '暂无聊天记录'}
                      </span>
                    </span>
                    <span className="text-xs text-ink-muted">
                      {relativeTime(s.lastTime)}
                      {s.unreadCount ? (
                        <b className="ml-1 text-accent-600">{s.unreadCount}</b>
                      ) : null}
                    </span>
                  </Link>
                ))
              )}
              <Link
                to="/chat"
                className="justify-center text-accent-600"
                onClick={() => setPanel(null)}
              >
                查看全部消息
                <ChevronRight size={16} />
              </Link>
            </div>
          )}
        </div>
      </nav>
      <div id="page-body" tabIndex={-1} className="outline-none" />
      {mobileNav && (
        <nav className="mobile-dock" aria-label="常用入口">
          <Link to="/" aria-current={home ? 'page' : undefined}>
            <Home />
            首页
          </Link>
          <Link to="/market" aria-current={market ? 'page' : undefined}>
            <Store />
            集市
          </Link>
          <Link to="/publish">
            <Plus className="dock-plus" />
            发布
          </Link>
          <Link to="/chat">
            <MessageCircle />
            消息
          </Link>
          <Link to={mine} aria-current={!home && !market ? 'page' : undefined}>
            <CircleUserRound />
            我的
          </Link>
        </nav>
      )}
      <AuthModal
        isOpen={login}
        onClose={() => setLogin(false)}
        onLoginSuccess={() => setLogin(false)}
      />
    </>
  );
}
