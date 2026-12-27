import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Heart, MapPin, Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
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
    location: string;
    image: string;
    seller: ProductSeller;
    timeAgo: string;
  };
  isSold?: boolean;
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

const ProductCard: React.FC<ProductCardProps> = ({ product, isSold = false, onNeedLogin }) => {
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
    if (!product?.id) return;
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
  }, [product?.id, authVersion]);

  const handleToggleFavorite = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();

    if (!isAuthenticated()) {
      onNeedLogin?.();
      return;
    }

    if (!product?.id) return;

    const next = !isFavorite;
    const requestAuthVersion = getAuthMutationVersion();
    setIsFavorite(next);
    try {
      if (next) {
        await favoriteApi.add(product.id);
        if (!mountedRef.current || requestAuthVersion !== getAuthMutationVersion()) return;
        if (favoriteIdsCache) favoriteIdsCache.add(product.id);
      } else {
        await favoriteApi.remove(product.id);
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
    }
  };

  return (
    <Link to={`/product/${product.id}`} className="block h-full">
      <motion.div
        whileHover={{ y: -4 }}
        className="group bg-surface rounded-[22px] overflow-hidden border border-line/80 shadow-card hover:-translate-y-1 hover:shadow-card-hover hover:border-accent-200 transition-all duration-300 h-full flex flex-col focus-within:ring-4 focus-within:ring-accent-500/10"
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-sand">
          <img
            src={product.image}
            alt={product.title}
            onError={handleProductImageError}
            className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-ink/20 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
          {isSold && (
            <div className="absolute inset-0 pointer-events-none bg-ink/35 backdrop-blur-[1px]">
              <img
                src="/images/sold-out.jpg"
                alt="已售出"
                className="w-full h-full object-cover opacity-80 mix-blend-luminosity"
              />
            </div>
          )}
          <div className="absolute top-3 right-3 flex flex-col items-end gap-1.5">
            <button
              type="button"
              aria-label={isFavorite ? '取消收藏' : '加入收藏'}
              className={`w-10 h-10 flex items-center justify-center bg-surface/90 backdrop-blur-md rounded-full border border-line/80 hover:bg-surface transition-all shadow-sm active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent-500/20 ${
                isFavorite ? 'text-rose-500' : 'text-ink-secondary hover:text-rose-500'
              }`}
              onClick={handleToggleFavorite}
            >
              <Heart size={16} className={isFavorite ? 'fill-rose-500' : ''} />
            </button>
            {favoriteTip && (
              <div className="px-3 py-1 rounded-full bg-ink text-white text-xs font-medium shadow-popover whitespace-nowrap">
                {favoriteTip}
              </div>
            )}
          </div>

          <div className="absolute bottom-3 left-3">
            <span className="bg-white/95 backdrop-blur-md px-2 py-1 rounded-lg text-[10px] font-semibold text-ink shadow-md border border-line/90 inline-flex items-center gap-1">
              <MapPin size={11} className="text-accent-500" />
              {product.location}
            </span>
          </div>
        </div>

        <div className="p-3 sm:p-5 flex flex-col flex-1">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-1.5 mb-1.5">
            <h3 className="font-semibold text-[14px] sm:text-[15px] text-ink line-clamp-2 group-hover:text-accent-600 transition-colors leading-snug min-w-0">
              {product.title}
            </h3>
            <span className="font-bold text-lg text-accent-600 tabular-nums shrink-0 leading-snug tracking-tight sm:self-start">
              ¥{product.price}
            </span>
          </div>

          <p className="hidden sm:line-clamp-2 text-ink-secondary text-xs leading-relaxed mb-4 flex-1">
            {product.description}
          </p>

          <div className="flex items-center justify-between pt-3 border-t border-line/80 text-xs text-ink-muted">
            <div className="flex items-center gap-2 min-w-0">
              <img
                src={product.seller.avatar}
                alt={product.seller.name}
                onError={handleAvatarError}
                className="w-5 h-5 rounded-full object-cover border border-line shrink-0"
              />
              <span className="truncate max-w-[96px] text-ink-secondary">
                {product.seller.name}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0 tabular-nums">
              <Clock size={11} />
              <span>{product.timeAgo}</span>
            </div>
          </div>
        </div>
      </motion.div>
    </Link>
  );
};

export default ProductCard;
