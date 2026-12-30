import { routeId } from '../lib/route-id';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Calendar,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Pencil,
  Package,
  Heart,
  ReceiptText,
} from 'lucide-react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import AuthModal from '../components/AuthModal';
import { Modal, Notice, Skeletons } from '../components/Surface';
import ProductCard from '../components/ProductCard';
import EditProfileModal from '../components/EditProfileModal';
import { chatApi, userApi } from '../api';
import {
  getCurrentUser,
  isAuthenticated,
  updateAuthSessionUser,
  useAuthSession,
} from '../lib/auth';
import { getDisplayAvatar, getUserAvatarUrl, getUserDisplayName } from '../lib/user-display';
import {
  handleAvatarError,
  handleProductImageError,
  PRODUCT_IMAGE_FALLBACK,
} from '../lib/image-fallback';
import { notify } from '../lib/notify';
import type { ProfileContainer } from '../lib/profile-update';
import type { ProductListItem, User, UserProfile as UserProfileType } from '@unimart/shared';
import camera from '../assets/campus/camera.webp';

import { toCard } from '../lib/product-display';

type MappedProduct = ReturnType<typeof toCard>;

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
  const [profileError, setProfileError] = useState(false);
  const [productError, setProductError] = useState(false);
  const [contacting, setContacting] = useState(false);
  const [choosing, setChoosing] = useState<ProductListItem[]>([]);
  const [resume, setResume] = useState(false);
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

  const chatAbout = async (productId: number) => {
    setContacting(true);
    try {
      const res = await chatApi.startChat(productId);
      if (!res.success || !res.data?.id) throw Error();
      navigate('/chat?sessionId=' + res.data.id);
    } catch {
      notify.error('打开聊天失败，请稍后重试');
    } finally {
      setContacting(false);
    }
  };
  const handleContactSeller = async () => {
    if (!isAuthenticated()) {
      setResume(true);
      setShowAuthModal(true);
      return;
    }
    if (String(getCurrentUser()?.id) === id) return;
    setContacting(true);
    try {
      const res = await userApi.getUserProducts(Number(id), 'ON_SALE', { limit: 100, offset: 0 });
      if (!res.success) throw Error();
      const sale = (res.data ?? []).filter((p) => !p.status || p.status === 'ON_SALE');
      if (!sale.length) {
        notify.warning('该用户当前没有可联系的在售商品。');
        return;
      }
      if (sale.length === 1) await chatAbout(sale[0].id);
      else setChoosing(sale);
    } catch {
      notify.error('暂时无法读取在售商品，请稍后再试');
    } finally {
      setContacting(false);
    }
  };

  const loadProductsByStatus = useCallback(
    async (status: ProductTab, activeProfile?: ProfileData | null, offset = 0, append = false) => {
      if (!id) return;
      const requestVersion = ++productsRequestVersion.current;

      try {
        setProductError(false);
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
          setProductError(true);
          return;
        }
        if (requestVersion !== productsRequestVersion.current) return;

        const sourceProfile = activeProfile;
        const list = productsRes.data || [];
        const mapped: MappedProduct[] = list.map((product: ProductListItem) => ({
          ...toCard(product),
          seller: {
            name: getUserDisplayName(
              product.seller,
              sourceProfile?.name || sourceProfile?.studentId || '同学',
            ),
            avatar:
              getUserAvatarUrl(product.seller) || getDisplayAvatar(sourceProfile, product.sellerId),
          },
        }));

        setProducts((previous) => (append ? [...previous, ...mapped] : mapped));
        setHasMoreProducts(mapped.length === profileProductPageSize);
      } catch (caughtError) {
        if (requestVersion !== productsRequestVersion.current) return;
        setProductError(true);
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
      setProfileError(false);
      setProductError(false);
      setProductsLoading(true);
      setChoosing([]);
      setShowEditModal(false);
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
        setProfileError(true);
        setProductsLoading(false);
        return;
      }

      const currentTab = getProductTabFromSearch(
        typeof window === 'undefined' ? '' : window.location.search,
      );
      await loadProductsByStatus(currentTab, nextProfile);
    } catch (caughtError) {
      if (requestVersion !== profileRequestVersion.current) return;
      setProfileError(true);
      setProductsLoading(false);
    } finally {
      if (requestVersion === profileRequestVersion.current) setProfileLoading(false);
    }
  }, [id, loadProductsByStatus]);

  const handleLoginSuccess = () => {
    setShowAuthModal(false);
    if (resume) {
      setResume(false);
      void handleContactSeller();
    }
    void loadData();
  };

  const handleProductTabClick = (tab: ProductTab) => {
    if (tab === activeProductTab) return;

    setProducts([]);
    setActiveProductTab(tab);
    syncProductTabToUrl(tab);
    setHasMoreProducts(false);
    void loadProductsByStatus(tab, profile, 0, false);
  };

  useEffect(() => {
    if (routeId(id)) {
      void loadData();
    } else {
      setProfileError(true);
      setProfileLoading(false);
      setProductsLoading(false);
    }
  }, [id, loadData]);

  // 登录恢复与公开资料并行加载，确认本人身份和当前资料后再打开编辑页。
  useEffect(() => {
    if (!isCurrentUser || profileError || profileLoading || !profile) return;
    if (new URLSearchParams(window.location.search).get('edit') === '1') setShowEditModal(true);
  }, [isCurrentUser, profile, profileLoading, profileError]);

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

  const avatarUrl = getDisplayAvatar(profile, profile?.id ?? id);
  const displayName = profileLoading ? undefined : getUserDisplayName(profile);
  const displayStudentId = profileLoading ? undefined : profile?.studentId;
  const displayMajor = profileLoading ? undefined : getProfileField(profile, 'major');
  const displayGrade = profileLoading ? undefined : getProfileField(profile, 'grade');
  const displayCampus = profileLoading ? undefined : getProfileField(profile, 'campus');
  const displayBio = profileLoading ? undefined : profile?.bio || profile?.profile?.bio;
  const displayCredit = profileLoading ? undefined : getProfileField(profile, 'credit');
  const displayJoinDate = profileLoading
    ? undefined
    : profile?.joinAt
      ? new Date(profile.joinAt).toLocaleDateString('zh-CN')
      : profile?.createdAt && new Date(profile.createdAt).getTime() > 0
        ? new Date(profile.createdAt).toLocaleDateString('zh-CN')
        : undefined;

  const closeEdit = () => {
    setShowEditModal(false);
    const url = new URL(window.location.href);
    if (url.searchParams.has('edit')) {
      url.searchParams.delete('edit');
      window.history.replaceState(window.history.state, '', url.pathname + url.search);
    }
  };
  return (
    <div className="um-shell">
      <Navbar />
      <main className="page-main page-width profile-page">
        {profileError ? (
          <Notice
            title="暂时无法查看这位同学的主页"
            error
            retry={routeId(id) ? () => void loadData() : undefined}
          />
        ) : (
          <>
            <div className="profile-header paper">
              <div className="campus-cover">
                <img src={camera} alt="" />
              </div>
              <div className="profile-intro">
                {profileLoading ? (
                  <LoadingLine className="size-24 rounded-full" />
                ) : (
                  <img
                    src={avatarUrl}
                    className="profile-avatar"
                    alt=""
                    onError={handleAvatarError}
                  />
                )}
                <div className="profile-text">
                  {profileLoading ? (
                    <>
                      <LoadingLine className="h-6 w-32" />
                      <LoadingLine className="w-48 h-4" />
                    </>
                  ) : (
                    <>
                      <h1>{displayName}</h1>
                      <p>
                        {[displayMajor, displayGrade].filter(Boolean).join(' · ') || '校园成员'}
                      </p>
                    </>
                  )}
                </div>
                {isCurrentUser ? (
                  <button
                    type="button"
                    aria-label="编辑个人信息"
                    className="action"
                    disabled={profileLoading}
                    onClick={() => setShowEditModal(true)}
                  >
                    <Pencil size={16} />
                    编辑资料
                  </button>
                ) : (
                  <button
                    type="button"
                    className="action primary"
                    disabled={contacting}
                    onClick={() => void handleContactSeller()}
                  >
                    <MessageCircle size={17} />
                    联系 Ta
                  </button>
                )}
              </div>
              {isCurrentUser && (
                <div className="profile-quick">
                  <Link to="/my-products">
                    <Package size={17} />
                    我的发布
                  </Link>
                  <Link to="/my-orders">
                    <ReceiptText size={17} />
                    我的订单
                  </Link>
                  <Link to="/my-favorites">
                    <Heart size={17} />
                    我的收藏
                  </Link>
                  <Link to="/chat">
                    <MessageCircle size={17} />
                    消息
                  </Link>
                </div>
              )}
            </div>
            <div className="profile-body">
              <aside className="paper sheet-pad">
                <h2>个人简介</h2>
                {profileLoading ? (
                  <>
                    <LoadingLine className="h-4 w-full" />
                    <LoadingLine className="h-4 w-3/4" />
                    <LoadingLine className="h-4 w-full" />
                  </>
                ) : (
                  <>
                    <p className="bio">{displayBio || '还没有填写个人简介。'}</p>
                    {displayCampus && (
                      <p>
                        <MapPin size={16} />
                        {displayCampus}
                      </p>
                    )}
                    {displayJoinDate && (
                      <p>
                        <Calendar size={16} />
                        {displayJoinDate} 加入
                      </p>
                    )}
                    {displayCredit != null && (
                      <p>
                        <ShieldCheck size={16} />
                        信用分 {displayCredit}
                      </p>
                    )}
                    {isCurrentUser && displayStudentId && <p>学号 {displayStudentId}</p>}
                  </>
                )}
              </aside>
              <section className="min-w-0">
                <div className="tab-line mb-5">
                  <button
                    aria-pressed={activeProductTab === 'ON_SALE'}
                    onClick={() => handleProductTabClick('ON_SALE')}
                  >
                    在售商品 {profile?.sellingCount ?? ''}
                  </button>
                  <button
                    aria-pressed={activeProductTab === 'SOLD'}
                    onClick={() => handleProductTabClick('SOLD')}
                  >
                    已卖出 {profile?.soldCount ?? ''}
                  </button>
                </div>
                <div className="goods-grid">
                  {productsLoading && !products.length ? (
                    <Skeletons count={3} />
                  ) : productError ? (
                    <Notice
                      title="商品加载失败"
                      retry={() => void loadProductsByStatus(activeProductTab, profile)}
                    />
                  ) : products.length === 0 ? (
                    <Notice
                      title={activeProductTab === 'ON_SALE' ? '暂无在售商品' : '暂无已卖出的商品'}
                      action={
                        isCurrentUser ? (
                          <Link className="action primary" to="/publish">
                            发布闲置
                          </Link>
                        ) : (
                          <Link className="action" to="/market">
                            去集市看看
                          </Link>
                        )
                      }
                    />
                  ) : (
                    products.map((p) => (
                      <ProductCard
                        key={p.id}
                        product={p}
                        isSold={activeProductTab === 'SOLD'}
                        onNeedLogin={handleNeedLogin}
                      />
                    ))
                  )}
                </div>
                {hasMoreProducts && !productsLoading && (
                  <button
                    className="action mt-5 w-full"
                    onClick={() =>
                      void loadProductsByStatus(activeProductTab, profile, products.length, true)
                    }
                  >
                    加载更多商品
                  </button>
                )}
              </section>
            </div>
          </>
        )}
      </main>
      <Footer />
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => {
          setShowAuthModal(false);
          setResume(false);
        }}
        onLoginSuccess={handleLoginSuccess}
      />
      <EditProfileModal
        isOpen={showEditModal && isCurrentUser}
        onClose={closeEdit}
        currentProfile={profile}
        onSuccess={handleEditSuccess}
      />
      {choosing.length > 0 && (
        <Modal title="想咨询哪件商品？" onClose={() => setChoosing([])}>
          <div className="choose-goods">
            {choosing.map((p) => (
              <button key={p.id} disabled={contacting} onClick={() => void chatAbout(p.id)}>
                <img
                  src={p.images?.[0]?.url || PRODUCT_IMAGE_FALLBACK}
                  onError={handleProductImageError}
                  alt=""
                />
                <strong>{p.title}</strong>
                <span>¥{p.price}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
};
export default UserProfile;
