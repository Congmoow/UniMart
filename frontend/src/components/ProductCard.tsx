import React, { useEffect, useRef, useState } from 'react';
import { Heart, MapPin, Clock } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { productState } from '../lib/product-display';
import { favoriteApi } from '../api';
import { getAuthMutationVersion, isAuthenticated } from '../lib/auth';
import { appQueryClient, queryKeys } from '../lib/queryClient';
import { handleAvatarError, handleProductImageError } from '../lib/image-fallback';

interface ProductSeller {
  avatar: string;
  name: string;
}

interface ProductCardProps {
  product: {
    id: number;
    title: string;
    description: string;
    price: number;
    originalPrice?: number | null;
    status?: string;
    location: string;
    image: string;
    seller: ProductSeller;
    timeAgo: string;
  };
  isSold?: boolean;
  compact?: boolean;
  favoriteAction?: React.ReactNode;
  onNeedLogin?: () => void;
}

// 商品卡片组件：展示商品缩略图、价格、位置、卖家信息，并支持收藏/取消收藏
// 使用模块级缓存避免对收藏列表的重复请求
let favoriteIdsCache: Set<number> | null = null;
let favoriteIdsPromise: Promise<Set<number>> | null = null;
let favoriteIdsCacheVersion = '';
let favoriteIdsInvalidation = 0;

const getFavoriteCacheVersion = (): string => {
  return `${getAuthMutationVersion()}:${favoriteIdsInvalidation}`;
};

export const loadFavoriteIds = async (): Promise<Set<number>> => {
  const requestVersion = getFavoriteCacheVersion();
  if (favoriteIdsCacheVersion !== requestVersion) {
    favoriteIdsCache = null;
    favoriteIdsPromise = null;
    favoriteIdsCacheVersion = requestVersion;
  }
  if (favoriteIdsCache) return favoriteIdsCache;
  if (!favoriteIdsPromise) {
    favoriteIdsPromise = (async () => {
      try {
        const ids = new Set<number>();
        let offset = 0;
        const pageSize = 100;
        let shouldContinue = true;
        while (shouldContinue) {
          const res = await favoriteApi.listMy({ limit: pageSize, offset });
          if (getFavoriteCacheVersion() !== requestVersion) {
            return new Set<number>();
          }
          if (!res.success) break;
          const page = res.data || [];
          page
            .map((favorite: any) => favorite?.product?.id ?? favorite?.productId)
            .filter((id: unknown): id is number => typeof id === 'number')
            .forEach((id) => ids.add(id));
          shouldContinue = page.length === pageSize;
          offset += page.length;
        }
        if (getFavoriteCacheVersion() !== requestVersion) {
          return new Set<number>();
        }
        favoriteIdsCache = ids;
        return ids;
      } catch {
        // 静默失败，视为没有收藏
      }
      const empty = new Set<number>();
      if (getFavoriteCacheVersion() === requestVersion) {
        favoriteIdsCache = empty;
      }
      return empty;
    })();
  }
  return favoriteIdsPromise;
};

export const invalidateFavoriteIdsCache = () => {
  favoriteIdsInvalidation += 1;
  favoriteIdsCache = null;
  favoriteIdsPromise = null;
  favoriteIdsCacheVersion = getFavoriteCacheVersion();
};

const ProductCard: React.FC<ProductCardProps> = ({
  product,
  isSold = false,
  onNeedLogin,
  compact,
  favoriteAction,
}) => {
  const location = useLocation();
  const state = isSold ? 'SOLD' : product.status;
  const [saving, setSaving] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [favoriteTip, setFavoriteTip] = useState('');
  const [authVersion, setAuthVersion] = useState(0);
  const favoriteTipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const showFavoriteTip = (message: string, duration: number) => {
    if (favoriteTipTimer.current) {
      clearTimeout(favoriteTipTimer.current);
    }
    setFavoriteTip(message);
    favoriteTipTimer.current = setTimeout(() => {
      favoriteTipTimer.current = null;
      setFavoriteTip('');
    }, duration);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (favoriteTipTimer.current) {
        clearTimeout(favoriteTipTimer.current);
        favoriteTipTimer.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const handleAuthChanged = () => {
      setAuthVersion((version) => version + 1);
    };
    window.addEventListener('auth:changed', handleAuthChanged);
    return () => {
      window.removeEventListener('auth:changed', handleAuthChanged);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    if (!product?.id || favoriteAction) return;
    if (!isAuthenticated()) {
      setIsFavorite(false);
      return;
    }
    void (async () => {
      const ids = await loadFavoriteIds();
      if (!mounted) return;
      setIsFavorite(ids.has(product.id));
    })();
    return () => {
      mounted = false;
    };
  }, [product?.id, authVersion, favoriteAction]);

  const handleToggleFavorite = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();

    if (!isAuthenticated()) {
      onNeedLogin?.();
      return;
    }

    if (!product?.id) return;

    if (saving) return;
    setSaving(true);
    const next = !isFavorite;
    const requestAuthVersion = getAuthMutationVersion();
    setIsFavorite(next);
    try {
      if (next) {
        const response = await favoriteApi.add(product.id);
        if (!response.success) throw new Error(response.message);
        if (!mountedRef.current || requestAuthVersion !== getAuthMutationVersion()) return;
        if (favoriteIdsCache) favoriteIdsCache.add(product.id);
      } else {
        const response = await favoriteApi.remove(product.id);
        if (!response.success) throw new Error(response.message);
        if (!mountedRef.current || requestAuthVersion !== getAuthMutationVersion()) return;
        if (favoriteIdsCache) favoriteIdsCache.delete(product.id);
      }
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.favorites.all });
      showFavoriteTip(next ? '已加入收藏' : '已取消收藏', 1500);
    } catch {
      if (!mountedRef.current || requestAuthVersion !== getAuthMutationVersion()) return;
      // 接口失败时回滚本地状态，避免与实际不一致
      setIsFavorite(!next);
      showFavoriteTip('收藏操作失败，请稍后重试', 2000);
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  return (
    <article className={compact ? 'goods-card horizontal' : 'goods-card'}>
      <Link
        className="goods-link"
        to={'/product/' + product.id}
        state={{ from: location.pathname + location.search, listing: true }}
        aria-label={product.title}
      >
        <div className="goods-photo">
          <img
            loading="lazy"
            src={product.image}
            alt={product.title}
            onError={handleProductImageError}
          />
          {state && state !== 'ON_SALE' && (
            <span className="status-overlay">{productState(state)}</span>
          )}
        </div>
        <div className="goods-info">
          <h3>{product.title}</h3>
          <div className="goods-price">
            <span className="price">¥{product.price}</span>
            {product.originalPrice != null && product.originalPrice > product.price && (
              <del>¥{product.originalPrice}</del>
            )}
          </div>
          {product.description && <p className="goods-description">{product.description}</p>}
          <div className="goods-meta">
            <span>
              <MapPin size={14} />
              {product.location}
            </span>
            <span>
              <Clock size={13} />
              {product.timeAgo}
            </span>
          </div>
          <div className="goods-owner">
            <img
              src={product.seller.avatar}
              alt={product.seller.name}
              onError={handleAvatarError}
            />
            <span>{product.seller.name}</span>
          </div>
        </div>
      </Link>
      <div className="goods-save">
        {favoriteAction ?? (
          <button
            type="button"
            aria-pressed={isFavorite}
            disabled={saving}
            aria-label={isFavorite ? '取消收藏' : '加入收藏'}
            onClick={handleToggleFavorite}
          >
            <Heart size={19} fill={isFavorite ? 'currentColor' : 'none'} />
          </button>
        )}
        {favoriteTip && <div role="status">{favoriteTip}</div>}
      </div>
    </article>
  );
};
export default ProductCard;
