import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Calendar, MapPin, MessageCircle, ShieldCheck, Pencil } from 'lucide-react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import AuthModal from '../components/AuthModal';
import ProductCard from '../components/ProductCard';
import EditProfileModal from '../components/EditProfileModal';
import { chatApi, userApi } from '../api';
import {
  getCurrentUser,
  isAuthenticated,
  updateAuthSessionUser,
  useAuthSession,
} from '../lib/auth';
import { getUserAvatarUrl, getUserDisplayName } from '../lib/user-display';
import { handleAvatarError } from '../lib/image-fallback';
import { notify } from '../lib/notify';
import type { ProfileContainer } from '../lib/profile-update';
import type { ProductListItem, User, UserProfile as UserProfileType } from '@unimart/shared';
import welcomeSvg from '../assets/welcome.svg';
import { PRODUCT_IMAGE_FALLBACK } from '../lib/image-fallback';

const formatTime = (timeStr: string | Date): string => {
  if (!timeStr) return '';

  const date = new Date(timeStr);
  if (Number.isNaN(date.getTime())) return '';

  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60000);
  if (diffMinutes < 60) return `${diffMinutes || 1}分钟前`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}小时前`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}天前`;

  return date.toLocaleDateString('zh-CN');
};

interface MappedProduct {
  id: number;
  title: string;
  price: number;
  description: string;
  image: string;
  location: string;
  timeAgo: string;
  seller: {
    name: string;
    avatar: string;
  };
}

type ProfileData = Omit<User, 'studentId'> & {
  profile?: UserProfileType;
  avatarUrl?: string;
  name?: string;
  studentId?: string;
  major?: string;
  grade?: string;
  campus?: string;
  bio?: string;
  credit?: number;
  joinAt?: string;
  sellingCount?: number;
  soldCount?: number;
};

type ProductTab = 'ON_SALE' | 'SOLD';

const PRODUCT_TAB_QUERY_KEY = 'tab';

const getProfileField = <T extends keyof UserProfileType>(
  profile: ProfileData | null,
  key: T,
): UserProfileType[T] | undefined => {
  const topLevelValue = profile?.[key as keyof ProfileData];
  return (topLevelValue as UserProfileType[T] | undefined) ?? profile?.profile?.[key];
};

const getProductTabFromSearch = (search: string): ProductTab => {
  const tab = new URLSearchParams(search).get(PRODUCT_TAB_QUERY_KEY);
  return tab === 'sold' ? 'SOLD' : 'ON_SALE';
};

const syncProductTabToUrl = (tab: ProductTab) => {
  if (typeof window === 'undefined') {
    return;
  }

  const url = new URL(window.location.href);
  url.searchParams.set(PRODUCT_TAB_QUERY_KEY, tab === 'SOLD' ? 'sold' : 'on-sale');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
};

const getInitialProfile = (userId: string | undefined): ProfileData | null => {
  if (!userId || typeof window === 'undefined') {
    return null;
  }

  const currentUser = getCurrentUser();
  if (currentUser && String(currentUser.id) === userId) {
    return {
      ...currentUser,
      avatarUrl: currentUser.avatar || currentUser.profile?.avatarUrl,
      name: getUserDisplayName(currentUser, currentUser.studentId),
      campus: currentUser.profile?.campus,
      major: currentUser.profile?.major,
      grade: currentUser.profile?.grade,
      bio: currentUser.profile?.bio,
      joinAt:
        currentUser.createdAt instanceof Date
          ? currentUser.createdAt.toISOString()
          : String(currentUser.createdAt),
    };
  }

  return null;
};

const buildSessionUser = (profileData: ProfileData, currentUser: User): User => {
  const nextAvatar = getUserAvatarUrl(profileData) || currentUser.avatar;

  return {
    ...currentUser,
    ...profileData,
    studentId: profileData.studentId || currentUser.studentId,
    avatar: nextAvatar,
    profile: {
      ...(currentUser.profile ?? {}),
      ...(profileData.profile ?? {}),
      id: profileData.profile?.id ?? currentUser.profile?.id ?? currentUser.id,
      userId: profileData.profile?.userId ?? currentUser.profile?.userId ?? currentUser.id,
      name: profileData.name || profileData.profile?.name || currentUser.profile?.name,
      studentId:
        profileData.studentId || profileData.profile?.studentId || currentUser.profile?.studentId,
      campus: getProfileField(profileData, 'campus') || currentUser.profile?.campus,
      major: getProfileField(profileData, 'major') || currentUser.profile?.major,
      grade: getProfileField(profileData, 'grade') || currentUser.profile?.grade,
      bio: profileData.bio || profileData.profile?.bio || currentUser.profile?.bio,
      avatarUrl: nextAvatar,
    },
  };
};

const syncCurrentUserCache = (profileData: ProfileData, currentUser: User | null) => {
  if (currentUser && String(currentUser.id) === String(profileData.id)) {
    updateAuthSessionUser(buildSessionUser(profileData, currentUser));
  }
};

const LoadingLine: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span
    aria-hidden="true"
    className={`inline-block rounded-md bg-sand animate-pulse align-middle ${className}`.trim()}
  />
);

const UserProfile: React.FC = () => {
  const { user: sessionUser } = useAuthSession();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<ProfileData | null>(() => getInitialProfile(id));
  const [products, setProducts] = useState<MappedProduct[]>([]);
  const [profileLoading, setProfileLoading] = useState(true);
  const [productsLoading, setProductsLoading] = useState(true);
  const [hasMoreProducts, setHasMoreProducts] = useState(false);
  const profileProductPageSize = 100;
  const productsRequestVersion = useRef(0);
  const profileRequestVersion = useRef(0);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [activeProductTab, setActiveProductTab] = useState<ProductTab>(() =>
    getProductTabFromSearch(typeof window === 'undefined' ? '' : window.location.search),
  );

  const currentUser = sessionUser;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const isCurrentUser = !!currentUser && String(currentUser.id) === id;

  const handleNeedLogin = () => {
    setShowAuthModal(true);
  };

  const handleContactSeller = async () => {
    if (!isAuthenticated()) {
      setShowAuthModal(true);
      return;
    }

    try {
      const productsRes = await userApi.getUserProducts(Number(id), 'ON_SALE', {
        limit: 1,
        offset: 0,
      });
      const targetProduct = productsRes.success ? productsRes.data?.[0] : undefined;
      if (!targetProduct) {
        notify.warning('该用户当前没有可联系的在售商品。');
        return;
      }
      const response = await chatApi.startChat(targetProduct.id);
      if (response.success && response.data?.id) {
        navigate(`/chat?sessionId=${response.data.id}`);
        return;
      }

      notify.error(response.message || '打开聊天失败，请稍后重试');
    } catch {
      notify.error('打开聊天失败，请稍后重试');
    }
  };

  const loadProductsByStatus = useCallback(
    async (status: ProductTab, activeProfile?: ProfileData | null, offset = 0, append = false) => {
      if (!id) return;
      const requestVersion = ++productsRequestVersion.current;

      try {
        setProductsLoading(true);

        const productsRes =
          offset === 0
            ? await userApi.getUserProducts(Number(id), status)
            : await userApi.getUserProducts(Number(id), status, {
                limit: profileProductPageSize,
                offset,
              });
        if (!productsRes.success) {
          if (requestVersion !== productsRequestVersion.current) return;
          console.error(productsRes.message || '加载商品列表失败');
          return;
        }
        if (requestVersion !== productsRequestVersion.current) return;

        const sourceProfile = activeProfile;
        const list = productsRes.data || [];
        const mapped: MappedProduct[] = list.map((product: ProductListItem) => ({
          id: product.id,
          title: product.title,
          price: product.price,
          description: product.description || '',
          image: product.images?.[0]?.url || PRODUCT_IMAGE_FALLBACK,
          location: product.location || '校内',
          timeAgo: formatTime(product.createdAt),
          seller: {
            name: getUserDisplayName(
              product.seller,
              sourceProfile?.name || sourceProfile?.studentId || '同学',
            ),
            avatar:
              getUserAvatarUrl(
                product.seller,
                getUserAvatarUrl(sourceProfile) ||
                  `https://api.dicebear.com/7.x/avataaars/svg?seed=${product.sellerId || product.id}`,
              ) || '',
          },
        }));

        setProducts((previous) => (append ? [...previous, ...mapped] : mapped));
        setHasMoreProducts(mapped.length === profileProductPageSize);
      } catch (caughtError) {
        if (requestVersion !== productsRequestVersion.current) return;
        console.error('加载商品列表失败', caughtError);
      } finally {
        if (requestVersion === productsRequestVersion.current) setProductsLoading(false);
      }
    },
    [id],
  );

  const loadData = useCallback(async () => {
    if (!id) return;
    const requestVersion = ++profileRequestVersion.current;
    productsRequestVersion.current += 1;
    setProducts([]);
    setHasMoreProducts(false);

    const initialTab = getProductTabFromSearch(
      typeof window === 'undefined' ? '' : window.location.search,
    );

    try {
      setProfileLoading(true);
      const initialProfile = getInitialProfile(id);
      setProfile(initialProfile);
      setActiveProductTab(initialTab);

      const profileRes = await userApi.getProfile(Number(id));
      if (requestVersion !== profileRequestVersion.current) return;
      let nextProfile = initialProfile;
      if (profileRes.success && profileRes.data) {
        nextProfile = profileRes.data as ProfileData;
        setProfile(nextProfile);
        syncCurrentUserCache(nextProfile, currentUserRef.current);
      } else {
        console.error(profileRes.message || '加载用户信息失败');
      }

      const currentTab = getProductTabFromSearch(
        typeof window === 'undefined' ? '' : window.location.search,
      );
      await loadProductsByStatus(currentTab, nextProfile);
    } catch (caughtError) {
      if (requestVersion !== profileRequestVersion.current) return;
      console.error('加载用户主页失败，请稍后重试', caughtError);
    } finally {
      if (requestVersion === profileRequestVersion.current) setProfileLoading(false);
    }
  }, [id, loadProductsByStatus]);

  const handleLoginSuccess = () => {
    setShowAuthModal(false);
    void loadData();
  };

  const handleProductTabClick = (tab: ProductTab) => {
    if (tab === activeProductTab) return;

    setActiveProductTab(tab);
    syncProductTabToUrl(tab);
    setHasMoreProducts(false);
    void loadProductsByStatus(tab, profile, 0, false);
  };

  useEffect(() => {
    if (id) {
      void loadData();
    }
  }, [id, loadData]);

  const handleEditSuccess = (updatedProfile: ProfileContainer) => {
    const nextProfile = {
      ...profile,
      ...updatedProfile,
      profile: {
        ...(profile?.profile ?? {}),
        ...(updatedProfile.profile ?? {}),
      },
    } as ProfileData;

    setProfile(nextProfile);
    try {
      syncCurrentUserCache(nextProfile, currentUser);
    } catch {
      // Ignore local cache sync errors.
    }
  };

  const avatarUrl = profileLoading ? '' : getUserAvatarUrl(profile);
  const displayName = profileLoading ? undefined : profile?.name || profile?.studentId;
  const displayStudentId = profileLoading ? undefined : profile?.studentId;
  const displayMajor = profileLoading ? undefined : getProfileField(profile, 'major');
  const displayGrade = profileLoading ? undefined : getProfileField(profile, 'grade');
  const displayCampus = profileLoading ? undefined : getProfileField(profile, 'campus');
  const displayBio = profileLoading ? undefined : profile?.bio || profile?.profile?.bio;
  const displayCredit = profileLoading ? undefined : (profile?.credit ?? 700);
  const displayJoinDate = profileLoading
    ? undefined
    : profile?.joinAt
      ? new Date(profile.joinAt).toLocaleDateString('zh-CN')
      : profile?.createdAt && new Date(profile.createdAt).getTime() > 0
        ? new Date(profile.createdAt).toLocaleDateString('zh-CN')
        : undefined;

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <Navbar />

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onLoginSuccess={handleLoginSuccess}
      />

      <main className="flex-1 pt-28 pb-20 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-surface rounded-3xl shadow-card border border-line overflow-hidden mb-8">
          {/* Modern Campus Blue Cover with Welcome SVG */}
          <div className="h-40 sm:h-44 bg-gradient-to-r from-accent-600 via-accent-500 to-campus-500 relative overflow-hidden">
            <div className="absolute -top-20 right-1/4 w-80 h-80 bg-white/15 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute top-5 left-6 sm:left-8 text-xs font-mono uppercase tracking-widest text-accent-100">
              UniMart Campus Profile
            </div>
            <img
              src={welcomeSvg}
              alt="个人主页欢迎插画"
              className="hidden sm:block absolute right-44 -bottom-6 h-52 pointer-events-none select-none opacity-95 drop-shadow-md"
            />
            {isCurrentUser && (
              <button
                type="button"
                onClick={() => setShowEditModal(true)}
                className="absolute top-5 right-5 sm:right-6 inline-flex items-center gap-1.5 bg-white/20 hover:bg-white/30 backdrop-blur-md text-white border border-white/25 px-4 py-1.5 rounded-full text-xs font-medium transition-colors"
              >
                <Pencil size={13} />
                编辑个人信息
              </button>
            )}
          </div>

          <div className="px-6 sm:px-8 pb-8">
            <div className="relative flex flex-wrap justify-between items-end gap-4 -mt-14 mb-7">
              <div className="w-28 h-28 rounded-full border-4 border-surface bg-sand shadow-card overflow-hidden">
                {profileLoading ? (
                  <div className="w-full h-full rounded-full bg-sand animate-pulse" />
                ) : avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={displayName || '用户头像'}
                    onError={handleAvatarError}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <img
                    src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${profile?.id || id || profile?.studentId || 'user'}`}
                    alt={displayName || '用户头像'}
                    onError={handleAvatarError}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>

              {!isCurrentUser && (
                <div className="pb-1">
                  <button
                    type="button"
                    onClick={() => void handleContactSeller()}
                    className="px-6 py-2.5 bg-accent-500 hover:bg-accent-600 text-white rounded-full text-sm font-semibold shadow-sm transition-all active:scale-[0.98] inline-flex items-center gap-2"
                  >
                    <MessageCircle size={16} />
                    联系 Ta
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
              {/* Left Profile Column */}
              <div className="md:col-span-4 space-y-5">
                <div>
                  <h1 className="text-2xl font-bold text-ink tracking-tight flex items-center gap-2">
                    {profileLoading ? <LoadingLine className="h-7 w-32" /> : displayName || '同学'}
                    <ShieldCheck className="text-emerald-600 shrink-0" size={19} />
                  </h1>
                  <p className="text-sm text-ink-secondary mt-1.5">
                    {displayStudentId && (
                      <span className="font-mono text-xs text-ink-muted">
                        {displayStudentId}
                        <span className="mx-1.5 text-ink-faint">·</span>
                      </span>
                    )}
                    {displayMajor || displayGrade ? (
                      <>
                        {displayMajor || '专业未设置'} · {displayGrade || '年级未设置'}
                      </>
                    ) : profileLoading ? (
                      <LoadingLine className="h-4 w-36" />
                    ) : (
                      <>专业未设置 · 年级未设置</>
                    )}
                  </p>
                </div>

                <div className="space-y-2.5 text-sm text-ink-secondary bg-canvas border border-line rounded-2xl p-4">
                  <div className="flex items-center gap-2.5">
                    <ShieldCheck size={15} className="text-emerald-600 shrink-0" />
                    <span>
                      {profileLoading ? (
                        <LoadingLine className="h-4 w-28" />
                      ) : (
                        <>
                          信用分：
                          <span className="font-bold text-ink tabular-nums">{displayCredit}</span>
                          <span className="text-xs text-emerald-700 ml-1">（良好）</span>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <MapPin size={15} className="text-accent-500 shrink-0" />
                    <span>
                      {profileLoading ? (
                        <LoadingLine className="h-4 w-20" />
                      ) : (
                        displayCampus || '校内'
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Calendar size={15} className="text-ink-muted shrink-0" />
                    <span className="tabular-nums">
                      {profileLoading ? (
                        <LoadingLine className="h-4 w-24" />
                      ) : (
                        displayJoinDate || '加入时间未知'
                      )}
                    </span>
                  </div>
                </div>

                <div className="p-4 bg-canvas rounded-2xl border border-line">
                  <h3 className="font-semibold text-ink mb-2 text-xs uppercase tracking-wider">
                    个人简介
                  </h3>
                  {displayBio ? (
                    <p className="text-sm text-ink-secondary leading-relaxed">{displayBio}</p>
                  ) : profileLoading ? (
                    <div className="space-y-2">
                      <div className="h-4 w-full rounded bg-sand animate-pulse" />
                      <div className="h-4 w-4/5 rounded bg-sand animate-pulse" />
                    </div>
                  ) : (
                    <p className="text-sm text-ink-muted leading-relaxed">
                      这个同学还没有填写个人简介。
                    </p>
                  )}
                </div>
              </div>

              {/* Right Products Column */}
              <div className="md:col-span-8">
                <div className="flex items-center gap-6 mb-6 border-b border-line pb-3">
                  <div
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') handleProductTabClick('ON_SALE');
                    }}
                    className={`relative cursor-pointer pb-2 border-b-2 transition-colors flex items-center gap-2 ${
                      activeProductTab === 'ON_SALE'
                        ? 'border-ink text-ink'
                        : 'border-transparent text-ink-muted hover:text-ink-secondary'
                    }`}
                    onClick={() => handleProductTabClick('ON_SALE')}
                  >
                    <span className="text-base font-bold">在售商品</span>
                    <span className="bg-sand text-ink text-xs font-semibold px-2 py-0.5 rounded-full tabular-nums">
                      {profile?.sellingCount ?? products.length}
                    </span>
                  </div>
                  <div
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') handleProductTabClick('SOLD');
                    }}
                    className={`relative cursor-pointer pb-2 border-b-2 transition-colors ${
                      activeProductTab === 'SOLD'
                        ? 'border-ink text-ink'
                        : 'border-transparent text-ink-muted hover:text-ink-secondary'
                    }`}
                    onClick={() => handleProductTabClick('SOLD')}
                  >
                    <span className="text-base font-bold tabular-nums">
                      已卖出 {profile?.soldCount ?? 0}
                    </span>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-5">
                  {productsLoading ? (
                    <div className="col-span-full text-center py-14 text-ink-muted text-sm">
                      {activeProductTab === 'ON_SALE'
                        ? '正在加载在售商品...'
                        : '正在加载已卖出商品...'}
                    </div>
                  ) : products.length === 0 ? (
                    <div className="col-span-full bg-canvas border border-line rounded-2xl text-center py-14 text-ink-muted text-sm">
                      {activeProductTab === 'ON_SALE' ? '暂无在售商品' : '暂无已卖出的商品'}
                    </div>
                  ) : (
                    products.map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        isSold={activeProductTab === 'SOLD'}
                        onNeedLogin={handleNeedLogin}
                      />
                    ))
                  )}
                </div>
                {hasMoreProducts && !productsLoading && (
                  <div className="mt-7 text-center">
                    <button
                      type="button"
                      onClick={() =>
                        void loadProductsByStatus(activeProductTab, profile, products.length, true)
                      }
                      className="px-5 py-2.5 rounded-full border border-line-strong text-sm font-medium text-ink-secondary hover:text-ink hover:bg-sand transition-colors"
                    >
                      加载更多商品
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      <Footer />

      <EditProfileModal
        isOpen={showEditModal}
        onClose={() => setShowEditModal(false)}
        currentProfile={profile}
        onSuccess={handleEditSuccess}
      />
    </div>
  );
};

export default UserProfile;
