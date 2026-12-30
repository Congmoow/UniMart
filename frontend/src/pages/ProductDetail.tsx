import { routeId } from '../lib/route-id';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronRight,
  Eye,
  Heart,
  MapPin,
  Maximize2,
  MessageCircle,
  Package,
  Share2,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import AuthModal from '../components/AuthModal';
import { Modal, Notice } from '../components/Surface';
import { productApi, chatApi, favoriteApi } from '../api';
import { invalidateFavoriteIdsCache, loadFavoriteIds } from '../components/ProductCard';
import { getCurrentUser, getAuthMutationVersion, useAuthSession } from '../lib/auth';
import { notify } from '../lib/notify';
import { queryKeys } from '../lib/queryClient';
import { getDisplayAvatar, getUserDisplayName } from '../lib/user-display';
import {
  handleAvatarError,
  handleProductImageError,
  PRODUCT_IMAGE_FALLBACK,
} from '../lib/image-fallback';
import { productState, relativeTime } from '../lib/product-display';

type Intent = 'chat' | 'buy' | 'save';

export default function ProductDetail() {
  const { id } = useParams();
  const productId = routeId(id) ?? 0;
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuthSession();
  const client = useQueryClient();
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState<Intent | null>(null);
  const [intent, setIntent] = useState<Intent | null>(null);
  const valid = Number.isSafeInteger(productId) && productId > 0;
  const query = useQuery({
    queryKey: queryKeys.products.detail(productId),
    enabled: valid,
    staleTime: 0,
    queryFn: async () => {
      const res = await productApi.getDetail(productId);
      if (!res.success || res.data?.id !== productId)
        throw Error(res.message || '商品不存在或已下架');
      return res.data;
    },
  });
  const item = query.data;
  useEffect(() => {
    setIndex(0);
    setZoom(false);
    setIntent(null);
    if (valid) void productApi.increaseView(productId).catch(() => {});
  }, [valid, productId]);
  useEffect(() => {
    let active = true;
    setSaved(false);
    if (user?.id)
      void loadFavoriteIds().then((ids) => {
        if (active) setSaved(ids.has(productId));
      });
    return () => {
      active = false;
    };
  }, [productId, user?.id]);

  const owned = user?.id === item?.sellerId;
  const onSale = item?.status === 'ON_SALE';
  const images = item?.images?.length ? item.images.map((i) => i.url) : [PRODUCT_IMAGE_FALLBACK];
  const run = async (action: Intent, afterLogin = false) => {
    if (!item || busy) return;
    const me = getCurrentUser();
    if (!me) {
      setIntent(action);
      return;
    }
    if (item.sellerId === me.id) {
      notify.info('这是你发布的商品，可在我的发布中管理');
      return;
    }
    if (action === 'buy') {
      if (onSale) navigate('/checkout/' + item.id, { state: { fromProduct: item.id } });
      return;
    }
    const version = getAuthMutationVersion();
    setBusy(action);
    try {
      if (action === 'chat') {
        const res = await chatApi.startChat(item.id);
        if (version !== getAuthMutationVersion()) return;
        if (!res.success || !res.data?.id) throw Error(res.message || '暂时无法联系卖家');
        navigate('/chat?sessionId=' + res.data.id);
      } else {
        if (afterLogin && (await loadFavoriteIds()).has(item.id)) {
          setSaved(true);
          return;
        }
        if (version !== getAuthMutationVersion()) return;
        const res = saved ? await favoriteApi.remove(item.id) : await favoriteApi.add(item.id);
        if (!res.success) throw Error();
        if (version !== getAuthMutationVersion()) return;
        invalidateFavoriteIdsCache();
        void client.invalidateQueries({ queryKey: queryKeys.favorites.all });
        setSaved(!saved);
        notify.success(saved ? '已取消收藏' : '已加入收藏');
      }
    } catch {
      notify.error(action === 'chat' ? '暂时无法开始聊天，请重试' : '收藏操作失败，请重试');
    } finally {
      setBusy(null);
    }
  };
  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      notify.success('已复制商品链接');
    } catch {
      notify.info('请复制浏览器地址栏中的链接');
    }
  };
  const thumbnails = images.length > 1 && (
    <div className="thumb-rail">
      {images.map((src, i) => (
        <button
          key={src + i}
          aria-pressed={index === i}
          aria-label={`查看第 ${i + 1} 张图片`}
          onClick={() => setIndex(i)}
        >
          <img src={src} alt="" onError={handleProductImageError} />
        </button>
      ))}
    </div>
  );
  return (
    <div className="um-shell detail-page">
      <Navbar />
      <main className="page-main page-width">
        <button
          type="button"
          className="backlink"
          onClick={() => (location.state?.listing ? navigate(-1) : navigate('/market'))}
        >
          <ArrowLeft size={16} />
          {location.state?.listing ? '返回浏览' : '返回集市'}
        </button>
        {query.isLoading ? (
          <div className="detail-grid" role="status">
            <div className="shimmer aspect-[4/3]" />
            <div className="shimmer h-72">
              {' '}
              <span className="sr-only">正在加载商品</span>
            </div>
          </div>
        ) : !item || query.isError ? (
          <Notice
            title="暂时无法查看这件商品"
            error
            retry={valid ? () => void query.refetch() : undefined}
            action={
              <Link to="/market" className="text-action">
                逛逛其他商品
              </Link>
            }
          >
            {query.error?.message || '链接无效或商品已下架。'}
          </Notice>
        ) : (
          <div className="detail-grid">
            <div className="detail-gallery">
              <button className="main-photo" onClick={() => setZoom(true)} aria-label="放大商品图">
                <img
                  src={images[index] || images[0]}
                  alt={item.title}
                  onError={handleProductImageError}
                />
                <span>
                  <Maximize2 size={15} />
                  {index + 1} / {images.length}
                </span>
              </button>
              {thumbnails}
            </div>
            <section className="detail-buy">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className={onSale ? 'tag green' : 'tag'}>{productState(item.status)}</span>
                  {item.category?.name && (
                    <Link
                      className="text-sm text-ink-muted hover:text-accent-600"
                      to={'/market?category=' + encodeURIComponent(item.category.name)}
                    >
                      {item.category.name}
                    </Link>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="round-action"
                    aria-label="分享商品"
                    onClick={share}
                  >
                    <Share2 size={18} />
                  </button>
                  {!owned && (
                    <button
                      className="round-action"
                      aria-pressed={saved}
                      aria-label={saved ? '取消收藏' : '加入收藏'}
                      disabled={busy === 'save'}
                      onClick={() => void run('save')}
                    >
                      <Heart size={19} className={saved ? 'fill-rose-500 text-rose-500' : ''} />
                    </button>
                  )}
                </div>
              </div>
              <h1 className="um-title mt-4 break-words">{item.title}</h1>
              <div className="deal-price">
                <strong>¥{item.price}</strong>
                {!!item.originalPrice && item.originalPrice > item.price && (
                  <>
                    <del>¥{item.originalPrice}</del>
                    <span>省 ¥{Number((item.originalPrice - item.price).toFixed(2))}</span>
                  </>
                )}
              </div>
              <div className="deal-meta">
                <span>
                  <MapPin />
                  {item.location || '校内'}
                </span>
                <span>{relativeTime(item.createdAt)}发布</span>
                <span>
                  <Eye />
                  {item.viewCount ?? 0} 次浏览
                </span>
              </div>
              <Link
                className="seller-line"
                to={'/user/' + item.sellerId}
                state={{ productId: item.id }}
              >
                <img
                  src={getDisplayAvatar(item.seller, item.sellerId)}
                  alt=""
                  onError={handleAvatarError}
                />
                <div className="flex-1 min-w-0">
                  <strong>{getUserDisplayName(item.seller)}</strong>
                  <p>{item.seller?.profile?.major || '卖家主页'}</p>
                </div>
                查看主页 <ChevronRight size={16} />
              </Link>
              <h2 className="font-bold mb-2">商品描述</h2>
              <p className="whitespace-pre-wrap break-words text-ink-secondary leading-7">
                {item.description || '卖家没有填写更多描述。'}
              </p>
              <div className="hint mt-6">
                <ShieldCheck size={18} />
                约在校园公共区域面交，验货后再付款。
              </div>
              <div className="deal-actions">
                {owned ? (
                  <Link className="action big primary" to="/my-products">
                    <Package size={18} />
                    管理我的商品
                  </Link>
                ) : !onSale ? (
                  <>
                    <span className="tag">{productState(item.status)}</span>
                    <Link
                      className="action big primary"
                      to={'/market' + (item.categoryId ? '?categoryId=' + item.categoryId : '')}
                    >
                      查看其他商品
                    </Link>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="action big"
                      disabled={!!busy}
                      onClick={() => void run('chat')}
                    >
                      <MessageCircle size={18} />
                      {busy === 'chat' ? '正在连接…' : '联系卖家'}
                    </button>
                    <button
                      type="button"
                      className="action big primary"
                      disabled={!!busy}
                      onClick={() => void run('buy')}
                    >
                      <ShoppingBag size={18} />
                      立即购买
                    </button>
                  </>
                )}
              </div>
            </section>
          </div>
        )}
      </main>
      {zoom && item && (
        <Modal wide title="商品图片" onClose={() => setZoom(false)}>
          <img
            className="mx-auto max-h-[62dvh] object-contain"
            src={images[index]}
            alt={item.title}
            onError={handleProductImageError}
          />
          {thumbnails}
        </Modal>
      )}
      <AuthModal
        isOpen={!!intent}
        onClose={() => setIntent(null)}
        onLoginSuccess={() => {
          setIntent(null);
          if (intent) void run(intent, true);
        }}
      />
      <Footer />
    </div>
  );
}
