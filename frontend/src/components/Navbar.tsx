import React, { useEffect, useState } from 'react';
import {
  Search,
  Bell,
  Plus,
  User,
  ShoppingBag,
  Menu,
  X,
  LogOut,
  Heart,
  Package,
  ChevronRight,
  Shield,
  MessageCircle,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import AuthModal from './AuthModal';
import BrandLogo from './BrandLogo';
import { chatApi } from '../api';
import { logout, useAuthSession } from '../lib/auth';
import { getUserDisplayName } from '../lib/user-display';
import { handleAvatarError } from '../lib/image-fallback';
import type { ChatSessionWithDetails } from '@unimart/shared';

interface UserData {
  id: number;
  username?: string;
  studentId?: string;
  name?: string;
  avatarUrl?: string;
  campus?: string;
  role?: string;
}

interface Notification {
  id: number;
  sessionId: number;
  fromName: string;
  avatarUrl: string;
  preview: string;
  time: string;
  unreadCount: number;
}

const formatNotificationTime = (isoStr: string | Date | undefined): string => {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) {
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
};

const Navbar: React.FC = () => {
  const { status, user } = useAuthSession();
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const unreadCount = notifications.reduce((sum, n) => sum + (n.unreadCount || 0), 0);
  const [showMobileNotifications, setShowMobileNotifications] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const isLoggedIn = status === 'authenticated';
  const currentUser: UserData | null = user
    ? {
        id: user.id,
        studentId: user.studentId,
        name: getUserDisplayName(user, user.studentId),
        avatarUrl: user.avatar || user.profile?.avatarUrl,
        campus: user.profile?.campus,
        role: user.role,
      }
    : null;

  const markAllNotificationsRead = async () => {
    const unreadSessions = notifications.filter((n) => n.unreadCount > 0);
    setNotifications((prev) => prev.map((n) => ({ ...n, unreadCount: 0 })));
    try {
      await Promise.all(unreadSessions.map((n) => chatApi.markAsRead(n.sessionId)));
    } catch {
      // ignore notification sync failures
    }
  };

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 12);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const loadNotifications = async () => {
      if (!isLoggedIn) {
        setNotifications([]);
        return;
      }
      try {
        const res = await chatApi.getList();
        if (res.success) {
          const list = res.data || [];
          const mapped: Notification[] = list.map((s: ChatSessionWithDetails) => {
            const name = s.partnerName || '同学';
            const seed = s.partnerId || name;
            const avatar =
              s.partnerAvatar ||
              `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(seed)}`;
            const preview =
              s.lastMessage?.type === 'IMAGE' ? '[图片]' : s.lastMessage?.content || '暂无聊天记录';
            return {
              id: s.id,
              sessionId: s.id,
              fromName: name,
              avatarUrl: avatar,
              preview,
              time: formatNotificationTime(s.lastTime),
              unreadCount: s.unreadCount || 0,
            };
          });
          setNotifications(mapped);
        }
      } catch {
        setNotifications([]);
      }
    };

    void loadNotifications();
  }, [isLoggedIn]);

  const handleSearchSubmit = () => {
    const q = searchKeyword.trim();
    if (!q) return;
    navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  const handleLoginSuccess = () => {
    setShowAuthModal(false);
  };

  const handleLogout = async () => {
    setIsMobileMenuOpen(false);
    await logout();
    navigate('/');
  };

  const currentUserDisplayName = getUserDisplayName(currentUser, '个人主页');
  const avatarUrl =
    currentUser?.avatarUrl ||
    `https://api.dicebear.com/7.x/avataaars/svg?seed=${
      currentUser?.id || currentUser?.studentId || currentUser?.username || 'guest'
    }`;

  const isHome = location.pathname === '/';
  const isMarket = location.pathname === '/market';

  return (
    <>
      <nav
        className={cn(
          'fixed top-0 left-0 right-0 z-50 transition-all duration-300',
          isScrolled
            ? 'bg-white/95 backdrop-blur-md border-b border-line py-3 shadow-[0_1px_12px_-6px_rgba(15,23,42,0.12)]'
            : 'bg-white border-b border-line py-3',
        )}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-4">
            {/* Brand + primary links */}
            <div className="flex items-center gap-7">
              <Link to="/" className="flex items-center gap-2.5 group shrink-0">
                <div className="rounded-xl shadow-sm shadow-accent-500/25 group-hover:shadow-md group-hover:scale-[1.03] transition-all duration-300">
                  <BrandLogo size={36} />
                </div>
                <span className="text-xl font-bold tracking-tight text-ink">
                  Uni<span className="text-accent-500">Mart</span>
                </span>
              </Link>

              <div className="hidden md:flex items-center gap-1">
                <Link
                  to="/"
                  className={cn(
                    'relative px-2 py-2 text-sm transition-colors after:absolute after:-bottom-1 after:left-2 after:right-2 after:h-0.5 after:rounded-full',
                    isHome
                      ? 'font-semibold text-accent-700 after:bg-accent-500'
                      : 'font-medium text-ink-secondary hover:text-ink after:bg-transparent',
                  )}
                >
                  首页
                </Link>
                <Link
                  to="/market"
                  className={cn(
                    'relative px-2 py-2 text-sm transition-colors after:absolute after:-bottom-1 after:left-2 after:right-2 after:h-0.5 after:rounded-full',
                    isMarket
                      ? 'font-semibold text-accent-700 after:bg-accent-500'
                      : 'font-medium text-ink-secondary hover:text-ink after:bg-transparent',
                  )}
                >
                  逛集市
                </Link>
              </div>
            </div>

            {/* Search bar */}
            <div className="hidden md:flex items-center flex-1 max-w-md relative group">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-muted group-focus-within:text-ink transition-colors">
                <Search size={16} />
              </div>
              <input
                type="text"
                placeholder="搜索教材、数码、生活好物..."
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleSearchSubmit();
                  }
                }}
                aria-label="搜索商品"
                className="block w-full rounded-xl border border-transparent bg-[#f2f6fb] py-2 pl-10 pr-4 text-sm text-ink outline-none transition-all duration-200 placeholder:text-ink-faint focus:border-accent-300 focus:bg-white focus:ring-4 focus:ring-accent-500/10"
              />
            </div>

            {/* Desktop actions */}
            <div className="hidden md:flex items-center gap-2.5 shrink-0">
              {/* Notifications */}
              <div
                className="relative group"
                onMouseEnter={() => {
                  if (unreadCount > 0) {
                    void markAllNotificationsRead();
                  }
                }}
              >
                <button
                  type="button"
                  aria-label="消息通知"
                  onClick={() => {
                    if (isLoggedIn) {
                      navigate('/chat');
                    } else {
                      setShowAuthModal(true);
                    }
                  }}
                  className="w-10 h-10 flex items-center justify-center text-ink-secondary hover:text-ink bg-surface hover:bg-sand border border-line rounded-full transition-colors relative"
                >
                  <Bell size={18} />
                  {isLoggedIn && unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-accent-500 text-white text-[10px] font-semibold leading-[18px] rounded-full border-2 border-canvas flex items-center justify-center tabular-nums">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>

                {isLoggedIn && (
                  <div className="absolute right-0 top-full pt-2.5 w-80 opacity-0 translate-y-1.5 invisible group-hover:opacity-100 group-hover:translate-y-0 group-hover:visible transition-all duration-200 ease-out z-50">
                    <div className="bg-surface rounded-2xl shadow-popover border border-line overflow-hidden">
                      <div className="px-4 py-3 flex items-center justify-between border-b border-line bg-canvas/60">
                        <span className="text-sm font-semibold text-ink">消息通知</span>
                        {unreadCount > 0 && (
                          <span className="text-xs font-medium text-accent-600 bg-accent-50 px-2 py-0.5 rounded-full tabular-nums">
                            {unreadCount} 条未读
                          </span>
                        )}
                      </div>

                      <div className="max-h-80 overflow-y-auto divide-y divide-line/60">
                        {notifications.length === 0 ? (
                          <div className="px-4 py-8 text-xs text-ink-muted text-center">
                            暂无新消息
                          </div>
                        ) : (
                          notifications.map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => navigate(`/chat?sessionId=${n.sessionId}`)}
                              className="w-full px-4 py-3 flex items-start gap-3 hover:bg-canvas transition-colors text-left"
                            >
                              <div className="w-9 h-9 rounded-full bg-sand border border-line overflow-hidden flex items-center justify-center text-xs font-medium text-ink-secondary shrink-0">
                                {n.avatarUrl ? (
                                  <img
                                    src={n.avatarUrl}
                                    alt={n.fromName}
                                    onError={handleAvatarError}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  n.fromName?.[0] || '聊'
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between mb-0.5">
                                  <span className="text-sm font-medium text-ink truncate">
                                    {n.fromName}
                                  </span>
                                  <span className="text-[11px] text-ink-muted ml-2 whitespace-nowrap tabular-nums">
                                    {n.time}
                                  </span>
                                </div>
                                <p className="text-xs text-ink-secondary truncate">{n.preview}</p>
                              </div>
                              {n.unreadCount > 0 && (
                                <span className="mt-1.5 w-2 h-2 rounded-full bg-accent-500 shrink-0" />
                              )}
                            </button>
                          ))
                        )}
                      </div>

                      <button
                        type="button"
                        className="w-full px-4 py-2.5 border-t border-line text-xs font-medium text-ink hover:bg-canvas transition-colors text-center"
                        onClick={() => navigate('/chat')}
                      >
                        查看全部消息
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* User menu / Login */}
              {isLoggedIn ? (
                <div className="relative group">
                  <Link
                    to={`/user/${currentUser?.id}`}
                    className="block w-10 h-10 rounded-full overflow-hidden border border-line hover:border-ink transition-colors bg-sand"
                  >
                    <img
                      src={avatarUrl}
                      alt="User"
                      onError={handleAvatarError}
                      className="w-full h-full object-cover"
                    />
                  </Link>

                  <div className="absolute right-0 top-full pt-2.5 w-72 opacity-0 translate-y-1.5 invisible group-hover:opacity-100 group-hover:translate-y-0 group-hover:visible transition-all duration-200 ease-out z-50">
                    <div className="bg-surface rounded-2xl shadow-popover border border-line p-2 overflow-hidden">
                      <Link
                        to={`/user/${currentUser?.id}`}
                        className="flex items-center gap-3.5 px-3 py-3 hover:bg-canvas rounded-xl transition-colors"
                      >
                        <div className="w-12 h-12 rounded-full bg-sand border border-line overflow-hidden shrink-0">
                          <img
                            src={avatarUrl}
                            alt=""
                            onError={handleAvatarError}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-sm text-ink truncate">
                            {currentUserDisplayName}
                          </p>
                          <p className="text-xs text-ink-muted mt-0.5 truncate">
                            {currentUser?.campus || '下沙校区'}
                          </p>
                        </div>
                        <ChevronRight size={16} className="text-ink-faint shrink-0" />
                      </Link>

                      <div className="h-px bg-line my-1.5 mx-2" />

                      <Link
                        to="/my-products"
                        className="menu-item-float flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-ink-secondary hover:text-ink hover:bg-canvas rounded-xl"
                      >
                        <Package size={17} />
                        <span className="flex-1">我的发布</span>
                        <ChevronRight size={15} className="text-ink-faint" />
                      </Link>
                      <Link
                        to="/my-orders"
                        className="menu-item-float flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-ink-secondary hover:text-ink hover:bg-canvas rounded-xl"
                      >
                        <ShoppingBag size={17} />
                        <span className="flex-1">我的订单</span>
                        <ChevronRight size={15} className="text-ink-faint" />
                      </Link>
                      <Link
                        to="/my-favorites"
                        className="menu-item-float flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-ink-secondary hover:text-ink hover:bg-canvas rounded-xl"
                      >
                        <Heart size={17} />
                        <span className="flex-1">我的收藏</span>
                        <ChevronRight size={15} className="text-ink-faint" />
                      </Link>
                      <Link
                        to="/chat"
                        className="menu-item-float flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-ink-secondary hover:text-ink hover:bg-canvas rounded-xl"
                      >
                        <MessageCircle size={17} />
                        <span className="flex-1">聊天消息</span>
                        <ChevronRight size={15} className="text-ink-faint" />
                      </Link>

                      {currentUser?.role === 'ADMIN' && (
                        <>
                          <div className="h-px bg-line my-1.5 mx-2" />
                          <Link
                            to="/admin"
                            className="menu-item-float flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-campus-600 hover:bg-campus-50 rounded-xl"
                          >
                            <Shield size={17} />
                            <span className="flex-1">管理后台</span>
                            <ChevronRight size={15} className="text-campus-500/50" />
                          </Link>
                        </>
                      )}

                      <div className="h-px bg-line my-1.5 mx-2" />

                      <button
                        type="button"
                        onClick={handleLogout}
                        className="menu-item-float w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-rose-600 hover:bg-rose-50 rounded-xl"
                      >
                        <LogOut size={17} />
                        退出登录
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAuthModal(true)}
                  className="h-10 px-4 rounded-full bg-surface hover:bg-sand border border-line flex items-center gap-2 text-sm font-medium text-ink transition-colors"
                >
                  <User size={16} />
                  <span>登录</span>
                </button>
              )}

              {/* Primary Publish CTA */}
              <Link to="/publish">
                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  className="h-10 flex items-center gap-1.5 bg-accent-500 hover:bg-accent-600 text-white px-5 rounded-xl text-sm font-semibold shadow-sm transition-colors"
                >
                  <Plus size={16} strokeWidth={2.5} />
                  <span>发布闲置</span>
                </motion.button>
              </Link>
            </div>

            {/* Mobile right icons */}
            <div className="flex items-center gap-2 md:hidden">
              <button
                type="button"
                aria-label="搜索"
                onClick={() => {
                  setIsMobileMenuOpen(true);
                  setShowMobileNotifications(false);
                }}
                className="w-9 h-9 flex items-center justify-center text-ink-secondary hover:bg-sand rounded-xl transition-colors"
              >
                <Search size={18} />
              </button>
              <div className="relative">
                <button
                  type="button"
                  aria-label="消息通知"
                  className="w-9 h-9 flex items-center justify-center text-ink-secondary hover:bg-sand rounded-full transition-colors relative"
                  onClick={() => {
                    const next = !showMobileNotifications;
                    setShowMobileNotifications(next);
                    if (next && unreadCount > 0) {
                      void markAllNotificationsRead();
                    }
                  }}
                >
                  <Bell size={19} />
                  {isLoggedIn && unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 bg-accent-500 text-white text-[10px] leading-[16px] rounded-full border-2 border-canvas flex items-center justify-center">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>

                {isLoggedIn && showMobileNotifications && (
                  <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-surface rounded-2xl shadow-popover border border-line overflow-hidden z-50">
                    <div className="px-4 py-3 flex items-center justify-between border-b border-line bg-canvas/60">
                      <span className="text-sm font-semibold text-ink">消息通知</span>
                      {unreadCount > 0 && (
                        <span className="text-xs text-accent-600 bg-accent-50 px-2 py-0.5 rounded-full">
                          {unreadCount} 条未读
                        </span>
                      )}
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-line/60">
                      {notifications.length === 0 ? (
                        <div className="px-4 py-6 text-xs text-ink-muted text-center">
                          暂无新消息
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              navigate(`/chat?sessionId=${n.sessionId}`);
                              setShowMobileNotifications(false);
                            }}
                            className="w-full px-4 py-3 flex items-start gap-3 hover:bg-canvas text-left"
                          >
                            <div className="w-9 h-9 rounded-full bg-sand overflow-hidden flex items-center justify-center text-xs font-medium text-ink-secondary shrink-0">
                              {n.avatarUrl ? (
                                <img
                                  src={n.avatarUrl}
                                  alt={n.fromName}
                                  onError={handleAvatarError}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                n.fromName?.[0] || '聊'
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between mb-0.5">
                                <span className="text-sm font-medium text-ink truncate">
                                  {n.fromName}
                                </span>
                                <span className="text-[11px] text-ink-muted ml-2 whitespace-nowrap">
                                  {n.time}
                                </span>
                              </div>
                              <p className="text-xs text-ink-secondary truncate">{n.preview}</p>
                            </div>
                            {n.unreadCount > 0 && (
                              <span className="mt-1.5 w-2 h-2 rounded-full bg-accent-500" />
                            )}
                          </button>
                        ))
                      )}
                    </div>

                    <button
                      type="button"
                      className="w-full px-4 py-2.5 border-t border-line text-xs font-medium text-ink hover:bg-canvas text-center"
                      onClick={() => {
                        navigate('/chat');
                        setShowMobileNotifications(false);
                      }}
                    >
                      查看全部消息
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label="打开菜单"
                onClick={() => {
                  setIsMobileMenuOpen(!isMobileMenuOpen);
                  setShowMobileNotifications(false);
                }}
                className="w-9 h-9 flex items-center justify-center text-ink rounded-full hover:bg-sand transition-colors"
              >
                {isMobileMenuOpen ? <X size={21} /> : <Menu size={21} />}
              </button>
            </div>
          </div>
        </div>
      </nav>

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onLoginSuccess={handleLoginSuccess}
      />

      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="fixed inset-0 top-[64px] z-40 bg-canvas/95 backdrop-blur-xl md:hidden p-5 overflow-y-auto border-t border-line"
          >
            <div className="flex flex-col gap-4 max-w-md mx-auto">
              <div className="relative">
                <Search
                  size={16}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted"
                />
                <input
                  type="text"
                  placeholder="搜索教材、数码、生活好物..."
                  value={searchKeyword}
                  onChange={(e) => setSearchKeyword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handleSearchSubmit();
                      setIsMobileMenuOpen(false);
                    }
                  }}
                  className="w-full pl-10 pr-4 py-3 rounded-2xl bg-surface border border-line focus:border-ink outline-none text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <Link
                  to="/market"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="py-3 text-center rounded-2xl bg-surface border border-line text-sm font-medium text-ink"
                >
                  逛集市
                </Link>
                <Link
                  to="/publish"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="py-3 text-center rounded-2xl bg-accent-500 text-white text-sm font-semibold"
                >
                  发布闲置
                </Link>
              </div>

              <div className="bg-surface border border-line rounded-2xl p-2 flex flex-col gap-1">
                {isLoggedIn ? (
                  <>
                    <Link
                      to={`/user/${currentUser?.id}`}
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="p-3 hover:bg-canvas rounded-xl flex items-center gap-3 text-sm font-semibold text-ink"
                    >
                      <div className="w-8 h-8 rounded-full bg-sand overflow-hidden border border-line">
                        <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
                      </div>
                      {currentUserDisplayName}
                    </Link>
                    <Link
                      to="/my-products"
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="p-3 hover:bg-canvas rounded-xl flex items-center gap-3 text-sm text-ink-secondary"
                    >
                      <Package size={18} /> 我的发布
                    </Link>
                    <Link
                      to="/my-orders"
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="p-3 hover:bg-canvas rounded-xl flex items-center gap-3 text-sm text-ink-secondary"
                    >
                      <ShoppingBag size={18} /> 我的订单
                    </Link>
                    <Link
                      to="/my-favorites"
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="p-3 hover:bg-canvas rounded-xl flex items-center gap-3 text-sm text-ink-secondary"
                    >
                      <Heart size={18} /> 我的收藏
                    </Link>
                    {currentUser?.role === 'ADMIN' && (
                      <Link
                        to="/admin"
                        onClick={() => setIsMobileMenuOpen(false)}
                        className="p-3 hover:bg-campus-50 rounded-xl flex items-center gap-3 text-sm text-campus-600 font-medium"
                      >
                        <Shield size={18} /> 管理后台
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="p-3 hover:bg-rose-50 text-rose-600 rounded-xl flex items-center gap-3 text-sm text-left font-medium"
                    >
                      <LogOut size={18} /> 退出登录
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAuthModal(true);
                      setIsMobileMenuOpen(false);
                    }}
                    className="p-3 hover:bg-canvas rounded-xl flex items-center gap-3 text-sm font-medium text-ink text-left"
                  >
                    <User size={18} /> 登录 / 注册
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    navigate('/chat');
                  }}
                  className="p-3 hover:bg-canvas rounded-xl flex items-center gap-3 text-sm text-ink-secondary text-left"
                >
                  <Bell size={18} /> 消息通知
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default Navbar;
