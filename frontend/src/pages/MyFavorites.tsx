import { FC } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import { motion, AnimatePresence } from 'framer-motion';
import { Heart, MapPin, Trash2, ShoppingBag } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { favoriteApi } from '../api';
import { invalidateFavoriteIdsCache } from '../components/ProductCard';
import { notify } from '../lib/notify';
import { queryKeys } from '../lib/queryClient';
import { useAuthSession } from '../lib/auth';
import { getUserDisplayName } from '../lib/user-display';
import {
  handleAvatarError,
  handleProductImageError,
  PRODUCT_IMAGE_FALLBACK,
} from '../lib/image-fallback';
import type { FavoriteWithProduct } from '@unimart/shared';

interface FavoriteItem {
  id: number;
  title: string;
  price: number;
  image: string;
  location: string;
  seller: {
    name: string;
    avatar: string;
  };
  originalPrice?: number;
}

const MyFavorites: FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuthSession();
  const userId = user?.id ?? 0;
  const pageSize = 50;

  const {
    data: favoritePages,
    isLoading: loading,
    error: queryError,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery<FavoriteItem[]>({
    queryKey: queryKeys.favorites.mine(userId),
    enabled: userId > 0,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const res = await favoriteApi.listMy({ limit: pageSize, offset: Number(pageParam) });
      if (!res.success) {
        throw new Error(res.message || '加载收藏列表失败');
      }
      const list = res.data || [];
      return list.map((item: FavoriteWithProduct) => {
        const product = item.product;
        const imageUrl = product.images?.[0]?.url || PRODUCT_IMAGE_FALLBACK;

        return {
          id: product.id,
          title: product.title,
          price: product.price,
          image: imageUrl,
          location: product.location || '校内',
          seller: {
            name: getUserDisplayName(product.seller, '同学'),
            avatar:
              product.seller?.avatar ||
              `https://api.dicebear.com/7.x/avataaars/svg?seed=${product.sellerId || product.id}`,
          },
          originalPrice: product.originalPrice || undefined,
        };
      });
    },
    getNextPageParam: (lastPage, _pages, lastPageParam) =>
      lastPage.length === pageSize ? Number(lastPageParam) + pageSize : undefined,
  });

  const favorites = favoritePages?.pages.flat() ?? [];

  const error = queryError instanceof Error ? queryError.message : '';

  const removeMutation = useMutation({
    mutationFn: (productId: number) => favoriteApi.remove(productId),
    onSuccess: () => {
      invalidateFavoriteIdsCache();
      void queryClient.invalidateQueries({ queryKey: queryKeys.favorites.all });
    },
    onError: (caughtError) => {
      console.error('取消收藏失败', caughtError);
      notify.error('取消收藏失败，请稍后重试');
    },
  });

  const handleRemove = async (productId: number) => {
    await removeMutation.mutateAsync(productId).catch(() => {});
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-28 pb-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-7">
          <div>
            <p className="text-xs font-semibold tracking-[0.16em] text-accent-600 mb-1.5">
              收藏清单
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-ink">我的收藏</h1>
            <p className="text-sm text-ink-secondary mt-1 tabular-nums">
              这里收录了你心动的闲置宝贝，已加载{' '}
              <span className="font-semibold text-ink">{favorites.length}</span> 件商品。
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-6 px-4 py-3 rounded-2xl bg-rose-50 border border-rose-200/80 text-rose-700 text-sm">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="bg-surface border border-line rounded-2xl overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/3] bg-sand" />
                <div className="p-4 space-y-3">
                  <div className="h-4 bg-sand rounded w-3/4" />
                  <div className="h-4 bg-sand rounded w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : favorites.length > 0 ? (
          <>
            <motion.div
              layout
              className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5 lg:gap-6"
            >
              <AnimatePresence>
                {favorites.map((item) => (
                  <motion.div
                    layout
                    key={item.id}
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.18 } }}
                    onClick={() => navigate(`/product/${item.id}`)}
                    className="group relative bg-surface rounded-2xl overflow-hidden border border-line shadow-card hover:shadow-card-hover hover:border-accent-200 hover:-translate-y-1 transition-all duration-300 cursor-pointer flex flex-col"
                  >
                    <div className="relative aspect-[4/3] overflow-hidden bg-sand">
                      <img
                        src={item.image}
                        alt={item.title}
                        onError={handleProductImageError}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                      />

                      <button
                        type="button"
                        aria-label="取消收藏"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleRemove(item.id);
                        }}
                        className="absolute top-2 right-2 sm:top-3 sm:right-3 w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center bg-surface/90 backdrop-blur-md border border-line rounded-full text-rose-500 shadow-sm hover:bg-rose-600 hover:text-white hover:border-rose-600 transition-colors z-20"
                        title="取消收藏"
                      >
                        <Trash2 size={15} />
                      </button>

                      <span className="absolute bottom-3 left-3 bg-white/95 backdrop-blur-md px-2.5 py-1 rounded-full text-xs font-medium text-ink shadow-md border border-line/90 inline-flex items-center gap-1">
                        <MapPin size={11} className="text-accent-500" />
                        {item.location}
                      </span>
                    </div>

                    <div className="p-4 flex flex-col flex-1">
                      <h3 className="font-semibold text-ink line-clamp-2 text-[13px] sm:text-[15px] leading-snug group-hover:text-accent-600 transition-colors mb-2">
                        {item.title}
                      </h3>

                      <div className="flex items-baseline gap-2 mb-4">
                        <span className="text-base sm:text-xl font-bold text-accent-600 tabular-nums whitespace-nowrap">
                          ¥{item.price}
                        </span>
                        {item.originalPrice && (
                          <span className="text-xs text-ink-muted line-through tabular-nums">
                            ¥{item.originalPrice}
                          </span>
                        )}
                      </div>

                      <div className="mt-auto flex items-center gap-2 pt-3 border-t border-line/80">
                        <div className="w-5 h-5 rounded-full bg-sand border border-line overflow-hidden shrink-0">
                          <img
                            src={item.seller.avatar}
                            alt={item.seller.name}
                            onError={handleAvatarError}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <span className="text-xs text-ink-secondary truncate">
                          {item.seller.name}
                        </span>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>
            {hasNextPage && (
              <div className="mt-6 text-center">
                <button
                  type="button"
                  disabled={isFetchingNextPage}
                  onClick={() => void fetchNextPage()}
                  className="px-5 py-2 rounded-full border border-line-strong text-sm font-medium text-ink-secondary hover:text-ink hover:bg-sand transition-colors disabled:opacity-60"
                >
                  {isFetchingNextPage ? '加载中...' : '加载更多收藏'}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col items-center justify-center py-24 px-6 bg-surface rounded-3xl border border-line text-center">
            <div className="w-16 h-16 bg-rose-50 rounded-2xl flex items-center justify-center mb-5 text-rose-500">
              <Heart size={28} />
            </div>
            <h3 className="text-lg font-bold text-ink mb-1.5">还没遇到心动的吗？</h3>
            <p className="text-ink-secondary text-sm mb-7">
              去集市逛逛，遇到喜欢的宝贝就先点亮红心收藏起来。
            </p>
            <Link
              to="/market"
              className="px-7 py-3 bg-ink hover:bg-slate-800 text-white rounded-full text-sm font-semibold transition-colors inline-flex items-center gap-2"
            >
              <ShoppingBag size={16} />
              前往集市
            </Link>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
};

export default MyFavorites;
