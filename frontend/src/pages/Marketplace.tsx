import React, { useEffect, useState } from 'react';
import { ChevronDown, SlidersHorizontal, PackageSearch } from 'lucide-react';
import Slider from 'rc-slider';
import 'rc-slider/assets/index.css';
import type { ProductListItem } from '@unimart/shared';
import { productApi } from '../api';
import { getUserDisplayName } from '../lib/user-display';
import AuthModal from '../components/AuthModal';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import ProductCard from '../components/ProductCard';
import openRafiki from '../assets/open-rafiki.svg';
import { PRODUCT_IMAGE_FALLBACK } from '../lib/image-fallback';
import { sortCategoriesByPublishOrder } from '../lib/product-categories';

const SORT_OPTIONS = ['最新发布', '价格最低', '价格最高', '浏览最多'] as const;
type SortOption = (typeof SORT_OPTIONS)[number];

interface CardProduct {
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

interface CategoryWithAll {
  id: number | null;
  name: string;
  icon?: string;
}

const DEFAULT_PRICE_RANGE: [number, number] = [0, 1000];

const formatTimeAgo = (createdAt?: string | Date | null): string => {
  if (!createdAt) return '';

  const date = new Date(createdAt);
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

const mapToCardProduct = (product: ProductListItem): CardProduct => ({
  id: product.id,
  title: product.title,
  price: product.price,
  description: product.description || '',
  image: product.images?.[0]?.url || PRODUCT_IMAGE_FALLBACK,
  location: product.location || '校内',
  timeAgo: formatTimeAgo(product.createdAt),
  seller: {
    name: getUserDisplayName(product.seller, '同学'),
    avatar:
      product.seller?.avatar ||
      `https://api.dicebear.com/7.x/avataaars/svg?seed=${product.sellerId || product.id}`,
  },
});

const sortKey = (label: SortOption): string => {
  switch (label) {
    case '价格最低':
      return 'priceAsc';
    case '价格最高':
      return 'priceDesc';
    case '浏览最多':
      return 'viewDesc';
    default:
      return 'latest';
  }
};

const Marketplace: React.FC = () => {
  const [categories, setCategories] = useState<CategoryWithAll[]>([{ id: null, name: '全部' }]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<SortOption>('最新发布');
  const [priceRange, setPriceRange] = useState<[number, number]>(DEFAULT_PRICE_RANGE);
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [isSortOpen, setIsSortOpen] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);

  const [minPrice, maxPrice] = priceRange;

  const handleNeedLogin = () => {
    setShowAuthModal(true);
  };

  const handleLoginSuccess = () => {
    setShowAuthModal(false);
  };

  const loadProducts = async (
    categoryId: number | null,
    sortLabel: SortOption,
    currentPriceRange: [number, number],
    targetPage = 0,
    append = false,
  ) => {
    try {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError('');

      const [currentMinPrice, currentMaxPrice] = currentPriceRange;
      const params: {
        sort: string;
        page: number;
        size: number;
        categoryId?: number;
        minPrice?: number;
        maxPrice?: number;
      } = {
        sort: sortKey(sortLabel),
        page: targetPage,
        size: 20,
      };

      if (categoryId != null) {
        params.categoryId = categoryId;
      }

      if (currentMinPrice > DEFAULT_PRICE_RANGE[0]) {
        params.minPrice = currentMinPrice;
      }

      if (currentMaxPrice < DEFAULT_PRICE_RANGE[1]) {
        params.maxPrice = currentMaxPrice;
      }

      const res = await productApi.getList(params);
      if (res.success) {
        const nextItems = res.data?.content || [];
        setProducts((prev) => {
          if (!append) return nextItems;
          const seen = new Set(prev.map((item) => item.id));
          return [...prev, ...nextItems.filter((item) => !seen.has(item.id))];
        });
        setPage(res.data?.number ?? targetPage);
        setTotalPages(res.data?.totalPages ?? 1);
      } else {
        setError(res.message || '加载商品列表失败');
      }
    } catch {
      setError('加载商品列表失败，请稍后重试');
    } finally {
      if (append) {
        setLoadingMore(false);
      } else {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    const init = async () => {
      try {
        const res = await productApi.getCategories();
        if (res.success && Array.isArray(res.data)) {
          const sorted = sortCategoriesByPublishOrder(res.data);
          setCategories([{ id: null, name: '全部' }, ...sorted]);

          const initialCategoryName =
            typeof window !== 'undefined'
              ? new URLSearchParams(window.location.search).get('category')
              : null;
          if (initialCategoryName) {
            const matched = sorted.find((item) => item.name === initialCategoryName);
            if (matched) {
              setSelectedCategoryId(matched.id);
            }
          }
        }
      } catch {
        // 分类加载失败时保留“全部”入口。
      }
    };

    void init();
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadProducts(selectedCategoryId, sortBy, priceRange);
    }, 300);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCategoryId, sortBy, minPrice, maxPrice]);

  const visibleProducts = products.filter((product) => product.status === 'ON_SALE');
  const hasUpperPriceBound = maxPrice < DEFAULT_PRICE_RANGE[1];
  const filteredProducts = visibleProducts.filter(
    (product) => product.price >= minPrice && (!hasUpperPriceBound || product.price <= maxPrice),
  );

  const emptyStateText =
    visibleProducts.length === 0
      ? '当前没有在售商品，试试其他分类或稍后再来看看。'
      : '没有符合当前价格区间的商品，试试调整筛选条件吧。';

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <Navbar />

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onLoginSuccess={handleLoginSuccess}
      />

      <main className="flex-1 pt-28 pb-20 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8">
        {/* Editorial Page Header & Unified Filter Card */}
        <div className="mb-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-accent-600 mb-1">
                Campus Marketplace
              </p>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-ink">发现好物</h1>
            </div>
            {!loading && (
              <p className="text-sm text-ink-muted tabular-nums">
                当前展示 <span className="font-semibold text-ink">{filteredProducts.length}</span>{' '}
                件在售闲置
              </p>
            )}
          </div>

          <div className="bg-surface border border-line rounded-3xl shadow-card flex flex-col md:flex-row md:items-stretch">
            {/* 经典校园小店 SVG 插画：左侧贴边全高展示 */}
            <div className="hidden md:block relative md:w-[224px] lg:w-[252px] min-h-[224px] shrink-0 rounded-l-[23px] overflow-hidden bg-gradient-to-br from-accent-50/95 via-accent-50/60 to-campus-50/45 border-r border-accent-100/80">
              <img
                src={openRafiki}
                alt="发现好物插画"
                className="absolute inset-0 w-full h-full object-contain object-bottom px-2 pt-2"
              />
            </div>

            <div className="flex-1 min-w-0 p-5 sm:p-6 lg:px-7 lg:py-6 space-y-6 flex flex-col justify-center">
              {/* Category Bar + Sort */}
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div data-testid="marketplace-category-bar" className="flex-1">
                  <div
                    data-testid="marketplace-category-list"
                    className="flex max-h-24 flex-wrap content-start gap-2"
                  >
                    {categories.map((category) => (
                      <button
                        key={category.id ?? 'all'}
                        type="button"
                        onClick={() => setSelectedCategoryId(category.id)}
                        className={`px-4 py-2 rounded-full whitespace-nowrap text-sm font-medium transition-all duration-200 ${
                          selectedCategoryId === category.id
                            ? 'bg-accent-500 text-white shadow-sm shadow-accent-500/25'
                            : 'bg-canvas text-ink-secondary border border-line hover:border-accent-300 hover:text-accent-600'
                        }`}
                      >
                        {category.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setIsSortOpen((prev) => !prev)}
                      className="inline-flex items-center justify-between gap-2.5 min-w-[132px] px-4 py-2 bg-canvas hover:bg-sand rounded-full text-sm font-medium text-ink border border-line transition-colors"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <SlidersHorizontal size={14} className="text-ink-muted" />
                        {sortBy}
                      </span>
                      <ChevronDown
                        size={14}
                        className={`text-ink-muted transition-transform duration-200 ${
                          isSortOpen ? 'rotate-180' : 'rotate-0'
                        }`}
                      />
                    </button>

                    {isSortOpen && (
                      <div className="absolute right-0 mt-2 w-40 bg-surface rounded-2xl shadow-popover border border-line p-1.5 z-20">
                        {SORT_OPTIONS.map((option) => (
                          <button
                            key={option}
                            type="button"
                            onClick={() => {
                              setSortBy(option);
                              setIsSortOpen(false);
                            }}
                            className={`w-full text-left px-3 py-2 text-sm flex items-center justify-between rounded-xl transition-colors ${
                              sortBy === option
                                ? 'bg-accent-50 text-accent-600 font-semibold'
                                : 'text-ink-secondary hover:bg-canvas hover:text-ink'
                            }`}
                          >
                            <span>{option}</span>
                            {sortBy === option && (
                              <span className="w-1.5 h-1.5 rounded-full bg-accent-500" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Price Range Slider */}
              <div className="pt-5 border-t border-line max-w-2xl">
                <div className="flex items-center justify-between text-xs font-medium mb-4">
                  <span className="text-ink-muted uppercase tracking-wider">价格区间</span>
                  <span className="text-sm font-semibold text-accent-600 bg-accent-50 border border-accent-100 px-3 py-1 rounded-full tabular-nums">
                    ¥{minPrice} – {maxPrice === DEFAULT_PRICE_RANGE[1] ? '¥1k+' : `¥${maxPrice}`}
                  </span>
                </div>
                <div className="px-2 pb-4">
                  <Slider
                    range
                    min={DEFAULT_PRICE_RANGE[0]}
                    max={DEFAULT_PRICE_RANGE[1]}
                    step={10}
                    value={priceRange}
                    onChange={(value) => setPriceRange(value as [number, number])}
                    marks={{
                      0: '¥0',
                      200: '¥200',
                      400: '¥400',
                      600: '¥600',
                      800: '¥800',
                      1000: '¥1k+',
                    }}
                    trackStyle={[{ backgroundColor: '#2563EB', height: 5 }]}
                    railStyle={{ backgroundColor: '#E2E8F0', height: 5 }}
                    handleStyle={[
                      {
                        borderColor: '#2563EB',
                        height: 18,
                        width: 18,
                        marginTop: -7,
                        backgroundColor: '#FFFFFF',
                        opacity: 1,
                        borderWidth: 3,
                        boxShadow: '0 2px 6px rgba(37, 99, 235, 0.22)',
                      },
                      {
                        borderColor: '#2563EB',
                        height: 18,
                        width: 18,
                        marginTop: -7,
                        backgroundColor: '#FFFFFF',
                        opacity: 1,
                        borderWidth: 3,
                        boxShadow: '0 2px 6px rgba(37, 99, 235, 0.22)',
                      },
                    ]}
                    dotStyle={{
                      borderColor: '#E2E8F0',
                      backgroundColor: '#FFFFFF',
                      borderWidth: 2,
                      bottom: -4,
                      width: 12,
                      height: 12,
                    }}
                    activeDotStyle={{
                      borderColor: '#2563EB',
                      backgroundColor: '#FFFFFF',
                      borderWidth: 2,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {error && (
          <div className="mb-6 px-4 py-3 rounded-2xl bg-rose-50 border border-rose-200/80 text-rose-700 text-sm">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-6">
          {loading ? (
            Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="bg-surface border border-line rounded-2xl overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/3] bg-sand" />
                <div className="p-4 space-y-3">
                  <div className="h-4 bg-sand rounded-lg w-3/4" />
                  <div className="h-3 bg-sand rounded-lg w-full" />
                  <div className="h-3 bg-sand rounded-lg w-1/2" />
                </div>
              </div>
            ))
          ) : filteredProducts.length === 0 ? (
            <div className="col-span-full bg-surface border border-line rounded-3xl py-16 px-6 text-center">
              <div className="w-12 h-12 rounded-2xl bg-sand text-ink-muted flex items-center justify-center mx-auto mb-3">
                <PackageSearch size={22} />
              </div>
              <p className="text-ink-secondary text-sm">{emptyStateText}</p>
            </div>
          ) : (
            filteredProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={mapToCardProduct(product)}
                onNeedLogin={handleNeedLogin}
              />
            ))
          )}
        </div>

        {!loading && page + 1 < totalPages && (
          <div className="mt-14 text-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() =>
                void loadProducts(selectedCategoryId, sortBy, priceRange, page + 1, true)
              }
              className="px-8 py-3 bg-surface border border-line hover:border-ink rounded-full text-ink text-sm font-medium transition-all shadow-card disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loadingMore ? '加载中...' : '加载更多商品'}
            </button>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
};

export default Marketplace;
