import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import AuthModal from '../components/AuthModal';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  MapPin,
  Clock,
  Heart,
  Share2,
  MessageCircle,
  ShieldCheck,
  ShoppingBag,
  Eye,
  ChevronRight,
  ArrowUpRight,
} from 'lucide-react';
import { productApi, chatApi, favoriteApi } from '../api';
import { invalidateFavoriteIdsCache, loadFavoriteIds } from '../components/ProductCard';
import { isAuthenticated } from '../lib/auth';
import { notify } from '../lib/notify';
import { queryKeys } from '../lib/queryClient';
import { getUserAvatarUrl, getUserDisplayName } from '../lib/user-display';
import {
  handleAvatarError,
  handleProductImageError,
  PRODUCT_IMAGE_FALLBACK,
} from '../lib/image-fallback';
import type { ProductWithDetails } from '@unimart/shared';

const formatTimeFromString = (timeStr: Date | string | undefined): string => {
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

interface ProductDetailState {
  id: number;
  title: string;
  price: number;
  originalPrice?: number | null;
  description: string;
  images: string[];
  location: string;
  timeAgo: string;
  viewCount: number;
  seller: {
    id: number;
    name: string;
    major: string;
    credit: string;
    avatar: string;
  };
}

const mapProductDetail = (rawProduct: ProductWithDetails): ProductDetailState => {
  const images = rawProduct.images.length
    ? rawProduct.images.map((image) => image.url)
    : [PRODUCT_IMAGE_FALLBACK];
  const sellerAvatar =
    getUserAvatarUrl(
      rawProduct.seller,
      `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
        String(rawProduct.sellerId || rawProduct.seller?.studentId || rawProduct.id),
      )}`,
    ) || '';

  return {
    id: rawProduct.id,
    title: rawProduct.title,
    price: rawProduct.price,
    originalPrice: rawProduct.originalPrice,
    description: rawProduct.description,
    images,
    location: rawProduct.location || '校内',
    timeAgo: formatTimeFromString(rawProduct.createdAt),
    viewCount: rawProduct.viewCount ?? 0,
    seller: {
      id: rawProduct.sellerId,
      name: getUserDisplayName(rawProduct.seller, '同学'),
      major: rawProduct.seller?.profile?.major || '在校学生',
      credit: '信用良好',
      avatar: sellerAvatar,
    },
  };
};

const ProductDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const productId = Number(id);
  const queryClient = useQueryClient();
  const [activeImageIndex, setActiveImageIndex] = useState<number>(0);
  const [isFavorite, setIsFavorite] = useState<boolean>(false);
  const [favoriteTip, setFavoriteTip] = useState<string>('');
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [authRefreshTick, setAuthRefreshTick] = useState<number>(0);
  const navigate = useNavigate();

  const {
    data: product = null,
    isLoading: loading,
    error: queryError,
  } = useQuery<ProductDetailState>({
    queryKey: queryKeys.products.detail(productId),
    enabled: Boolean(id) && Number.isFinite(productId) && productId > 0,
    queryFn: async () => {
      const res = await productApi.getDetail(productId);
      if (!res.success) {
        throw new Error(res.message || '加载商品详情失败');
      }
      return mapProductDetail(res.data);
    },
  });

  const error = queryError instanceof Error ? queryError.message : '';

  useEffect(() => {
    setActiveImageIndex(0);
  }, [id]);

  useEffect(() => {
    if (!id) return;

    void (async () => {
      try {
        await productApi.increaseView(Number(id));
      } catch {
        // Ignore view-count failures because they are non-blocking.
      }
    })();
  }, [id]);

  useEffect(() => {
    let cancelled = false;

    const loadFavoriteState = async () => {
      if (!id) return;
      if (!isAuthenticated()) {
        setIsFavorite(false);
        return;
      }

      try {
        const favoriteIds = await loadFavoriteIds();
        if (cancelled) return;
        setIsFavorite(favoriteIds.has(Number(id)));
      } catch {
        // Ignore favorite preload failures.
      }
    };

    void loadFavoriteState();
    return () => {
      cancelled = true;
    };
  }, [id, authRefreshTick]);

  const handleToggleFavorite = async () => {
    if (!isAuthenticated()) {
      setShowAuthModal(true);
      return;
    }

    if (!product?.id) return;

    const next = !isFavorite;
    setIsFavorite(next);
    try {
      if (next) {
        await favoriteApi.add(product.id);
      } else {
        await favoriteApi.remove(product.id);
      }
      invalidateFavoriteIdsCache();
      void queryClient.invalidateQueries({ queryKey: queryKeys.favorites.all });
      setFavoriteTip(next ? '已加入收藏' : '已取消收藏');
      window.setTimeout(() => setFavoriteTip(''), 1500);
    } catch (caughtError) {
      console.error('收藏操作失败', caughtError);
      setIsFavorite(!next);
      setFavoriteTip('收藏操作失败，请稍后重试');
      window.setTimeout(() => setFavoriteTip(''), 2000);
    }
  };

  const handleShare = async () => {
    try {
      if (navigator.clipboard && window.location?.href) {
        await navigator.clipboard.writeText(window.location.href);
        notify.success('商品链接已复制到剪贴板');
      }
    } catch {
      notify.info('请复制浏览器地址栏链接分享');
    }
  };

  const handleContactSeller = async () => {
    if (!isAuthenticated()) {
      setShowAuthModal(true);
      return;
    }

    if (!product) return;

    try {
      const res = await chatApi.startChat(product.id);
      if (res.success && res.data) {
        const sessionId = res.data.id;
        navigate(sessionId ? `/chat?sessionId=${sessionId}` : '/chat');
      } else {
        notify.error(res.message || '发起聊天失败，请稍后重试');
      }
    } catch (caughtError) {
      console.error('发起聊天失败', caughtError);
      notify.error('发起聊天失败，请稍后重试');
    }
  };

  const handleCheckout = () => {
    if (!isAuthenticated()) {
      setShowAuthModal(true);
      return;
    }

    if (product?.id) {
      navigate(`/checkout/${product.id}`);
    }
  };

  const handleLoginSuccess = () => {
    setShowAuthModal(false);
    setAuthRefreshTick((tick) => tick + 1);
  };

  const currentImage = product?.images[activeImageIndex] || product?.images[0];
  const discountRate =
    product?.originalPrice && product.originalPrice > product.price
      ? Math.max(1, Math.round((product.price / product.originalPrice) * 100) / 10)
      : null;

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <Navbar />

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onLoginSuccess={handleLoginSuccess}
      />

      <main className="flex-1 pt-24 pb-20 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-1.5 text-xs text-ink-muted mb-5 sm:mb-7">
          <Link to="/" className="hover:text-ink transition-colors">
            首页
          </Link>
          <ChevronRight size={13} />
          <Link to="/market" className="hover:text-ink transition-colors">
            逛集市
          </Link>
          <ChevronRight size={13} />
          <span className="text-ink-secondary truncate max-w-[240px]">
            {product?.title || '商品详情'}
          </span>
        </nav>

        {loading && (
          <div className="grid lg:grid-cols-12 gap-10 animate-pulse">
            <div className="lg:col-span-7 space-y-4">
              <div className="aspect-[4/3] rounded-3xl bg-sand" />
              <div className="grid grid-cols-4 gap-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="aspect-square rounded-2xl bg-sand" />
                ))}
              </div>
            </div>
            <div className="lg:col-span-5 space-y-5">
              <div className="h-9 bg-sand rounded-xl w-3/4" />
              <div className="h-10 bg-sand rounded-xl w-1/3" />
              <div className="h-40 bg-sand rounded-2xl" />
              <div className="h-24 bg-sand rounded-2xl" />
            </div>
          </div>
        )}

        {error && !loading && (
          <div className="bg-surface border border-line rounded-3xl py-20 px-6 text-center">
            <p className="text-rose-600 text-sm mb-4">{error}</p>
            <Link
              to="/market"
              className="inline-flex items-center gap-2 px-6 py-2.5 bg-ink text-white rounded-full text-sm font-medium"
            >
              返回集市
            </Link>
          </div>
        )}

        {!loading && !error && product && (
          <div className="grid lg:grid-cols-12 gap-7 lg:gap-10 items-start">
            {/* Left Image Gallery */}
            <div className="lg:col-span-7 space-y-4">
              <div className="relative aspect-[4/3] rounded-[26px] overflow-hidden bg-sand border border-line/80 shadow-card group">
                <img
                  src={currentImage}
                  alt={product.title}
                  onError={handleProductImageError}
                  className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                />
                {product.images.length > 1 && (
                  <span className="absolute bottom-4 right-4 px-3 py-1 rounded-full bg-ink/75 backdrop-blur-md text-white text-xs font-medium tabular-nums">
                    {activeImageIndex + 1} / {product.images.length}
                  </span>
                )}
              </div>

              {product.images.length > 1 && (
                <div className="grid grid-cols-4 sm:grid-cols-5 gap-3">
                  {product.images.map((image, index) => (
                    <button
                      type="button"
                      key={index}
                      onClick={() => setActiveImageIndex(index)}
                      className={`aspect-square rounded-2xl overflow-hidden bg-sand border-2 transition-all ${
                        activeImageIndex === index
                          ? 'border-ink ring-2 ring-ink/10 opacity-100'
                          : 'border-transparent opacity-70 hover:opacity-100'
                      }`}
                    >
                      <img src={image} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Right Product Info & Sticky Action */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-surface border border-line/80 rounded-[26px] p-5 sm:p-6 shadow-card space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink leading-snug">
                    {product.title}
                  </h1>
                  <div className="flex gap-2 items-center shrink-0">
                    <button
                      type="button"
                      aria-label="分享商品"
                      onClick={() => void handleShare()}
                      className="w-10 h-10 flex items-center justify-center rounded-full bg-canvas border border-line text-ink-secondary hover:text-ink hover:bg-sand transition-colors"
                    >
                      <Share2 size={17} />
                    </button>
                    <div className="relative">
                      <button
                        type="button"
                        aria-label={isFavorite ? '取消收藏' : '加入收藏'}
                        className={`w-10 h-10 flex items-center justify-center rounded-full border transition-colors ${
                          isFavorite
                            ? 'text-rose-500 bg-rose-50 border-rose-200'
                            : 'bg-canvas border-line text-ink-secondary hover:text-rose-500 hover:bg-rose-50/60'
                        }`}
                        onClick={() => void handleToggleFavorite()}
                      >
                        <Heart size={17} className={isFavorite ? 'fill-rose-500' : ''} />
                      </button>
                      {favoriteTip && (
                        <div className="absolute right-0 mt-2 px-3 py-1 rounded-full bg-ink text-white text-xs font-medium shadow-popover whitespace-nowrap z-10">
                          {favoriteTip}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Price Block */}
                <div className="flex items-baseline flex-wrap gap-3 pb-5 border-b border-line">
                  <span className="text-4xl font-bold text-accent-600 tabular-nums tracking-tight">
                    ¥{product.price}
                  </span>
                  {product.originalPrice && (
                    <span className="text-base text-ink-muted line-through tabular-nums">
                      原价 ¥{product.originalPrice}
                    </span>
                  )}
                  {discountRate && (
                    <span className="px-2.5 py-0.5 rounded-full bg-accent-50 text-accent-700 text-xs font-semibold tabular-nums">
                      约 {discountRate} 折
                    </span>
                  )}
                </div>

                {/* Metadata pills */}
                <div className="flex flex-wrap gap-2 text-xs text-ink-secondary">
                  <span className="inline-flex items-center gap-1.5 bg-canvas border border-line px-3 py-1.5 rounded-full">
                    <MapPin size={13} className="text-accent-500" />
                    {product.location}
                  </span>
                  <span className="inline-flex items-center gap-1.5 bg-canvas border border-line px-3 py-1.5 rounded-full tabular-nums">
                    <Clock size={13} className="text-ink-muted" />
                    {product.timeAgo}
                  </span>
                  <span
                    className="inline-flex items-center gap-1.5 bg-canvas border border-line px-3 py-1.5 rounded-full tabular-nums"
                    title="浏览量"
                  >
                    <Eye size={13} className="text-ink-muted" />
                    {product.viewCount ?? 0} 人看过
                  </span>
                  <span className="inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200/70 text-emerald-700 px-3 py-1.5 rounded-full font-medium">
                    <ShieldCheck size={13} />
                    {product.seller.credit}
                  </span>
                </div>

                {/* Description */}
                <div className="pt-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted mb-2.5">
                    商品描述
                  </h3>
                  <p className="text-ink-secondary text-sm leading-relaxed whitespace-pre-line">
                    {product.description}
                  </p>
                </div>

                {/* Actions */}
                <div className="flex gap-3 pt-4 sticky bottom-3 bg-surface/95 backdrop-blur-md p-2 -mx-2 rounded-full lg:static lg:p-0 lg:bg-transparent lg:mx-0 border border-line lg:border-none shadow-popover lg:shadow-none">
                  <button
                    type="button"
                    onClick={handleCheckout}
                    className="flex-1 py-3.5 bg-accent-500 hover:bg-accent-600 text-white rounded-full font-semibold text-sm shadow-sm transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                  >
                    <ShoppingBag size={18} />
                    <span>立即购买</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleContactSeller()}
                    className="flex-1 py-3.5 bg-surface text-ink border border-line hover:border-ink hover:bg-canvas rounded-full font-semibold text-sm transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                  >
                    <MessageCircle size={18} />
                    联系卖家
                  </button>
                </div>
              </div>

              {/* Seller Card */}
              <div className="bg-surface border border-line rounded-3xl p-5 shadow-card flex items-center justify-between gap-4">
                <Link
                  to={product.seller.id ? `/user/${product.seller.id}` : '#'}
                  className="flex items-center gap-3.5 group min-w-0"
                >
                  <img
                    src={product.seller.avatar}
                    alt={product.seller.name}
                    onError={handleAvatarError}
                    className="w-12 h-12 rounded-full bg-sand border border-line object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <h3 className="font-semibold text-ink group-hover:text-accent-600 transition-colors truncate">
                      {product.seller.name}
                    </h3>
                    <p className="text-xs text-ink-muted truncate mt-0.5">{product.seller.major}</p>
                  </div>
                </Link>
                <Link
                  to={product.seller.id ? `/user/${product.seller.id}` : '#'}
                  className="inline-flex items-center gap-1 px-4 py-2 bg-canvas hover:bg-sand border border-line text-ink rounded-full text-xs font-medium transition-colors shrink-0"
                >
                  查看主页
                  <ArrowUpRight size={13} />
                </Link>
              </div>
            </div>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
};

export default ProductDetail;
