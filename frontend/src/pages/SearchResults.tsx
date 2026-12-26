import { useEffect, useState, FC, FormEvent } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, PackageX, ArrowLeft, Sparkles, MapPin, Tag, X } from 'lucide-react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import AuthModal from '../components/AuthModal';
import ProductCard from '../components/ProductCard';
import { productApi } from '../api';
import { getUserDisplayName } from '../lib/user-display';
import { PRODUCT_IMAGE_FALLBACK } from '../lib/image-fallback';
import type { Category, ProductFacets, ProductListItem, SearchSuggestion } from '@unimart/shared';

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

const formatRelativeTime = (date: Date | null): string => {
  if (!date || Number.isNaN(date.getTime())) return '';

  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60000);
  if (diffMinutes < 60) return `${diffMinutes || 1}分钟前`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}小时前`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}天前`;

  return date.toLocaleDateString('zh-CN');
};

const mapToCardProduct = (product: ProductListItem): CardProduct => {
  const createdAt = product.createdAt ? new Date(product.createdAt) : null;

  return {
    id: product.id,
    title: product.title,
    price: product.price,
    description: product.description || '',
    image: product.images?.[0]?.url || PRODUCT_IMAGE_FALLBACK,
    location: product.location || '校内',
    timeAgo: formatRelativeTime(createdAt),
    seller: {
      name: getUserDisplayName(product.seller, '同学'),
      avatar:
        product.seller?.avatar ||
        `https://api.dicebear.com/7.x/avataaars/svg?seed=${product.sellerId || product.id}`,
    },
  };
};

const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.05,
    },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 14 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.3 },
  },
};

const SearchResults: FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') || '';
  const selectedCategoryId = searchParams.get('categoryId')
    ? Number(searchParams.get('categoryId'))
    : undefined;
  const selectedLocation = searchParams.get('location') || '';

  const [inputValue, setInputValue] = useState<string>(query);
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [facets, setFacets] = useState<ProductFacets | undefined>();
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [reloadTick, setReloadTick] = useState<number>(0);

  useEffect(() => {
    setInputValue(query);
  }, [query]);

  useEffect(() => {
    const loadCategories = async () => {
      try {
        const res = await productApi.getCategories();
        if (res.success && Array.isArray(res.data)) {
          setCategories(res.data);
        }
      } catch {
        // Facet chips fall back to category IDs if labels fail to load.
      }
    };
    void loadCategories();
  }, []);

  useEffect(() => {
    const trimmed = inputValue.trim();
    if (!trimmed || trimmed === query) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await productApi.getSuggestions(trimmed, 6);
        if (res.success && Array.isArray(res.data)) {
          setSuggestions(res.data);
        }
      } catch {
        setSuggestions([]);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [inputValue, query]);

  const handleNeedLogin = () => {
    setShowAuthModal(true);
  };

  const handleLoginSuccess = () => {
    setShowAuthModal(false);
  };

  const applyFilter = (updates: { q?: string; categoryId?: number; location?: string }) => {
    const next = new URLSearchParams(searchParams);
    if (updates.q !== undefined) {
      if (updates.q.trim()) next.set('q', updates.q.trim());
      else next.delete('q');
    }
    if ('categoryId' in updates) {
      if (updates.categoryId) next.set('categoryId', String(updates.categoryId));
      else next.delete('categoryId');
    }
    if ('location' in updates) {
      if (updates.location) next.set('location', updates.location);
      else next.delete('location');
    }
    setShowSuggestions(false);
    setSearchParams(next);
  };

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    applyFilter({ q: inputValue });
  };

  useEffect(() => {
    const fetchResults = async () => {
      if (!query.trim()) {
        setProducts([]);
        setFacets(undefined);
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setError('');
        const res = await productApi.getList({
          keyword: query,
          categoryId: selectedCategoryId,
          location: selectedLocation || undefined,
          page: 0,
          size: 20,
        });

        if (res.success) {
          const list = res.data?.content || [];
          setProducts(list.filter((product) => product.status === 'ON_SALE'));
          setFacets(res.data?.facets);
        } else {
          setError(res.message || '搜索出错了');
        }
      } catch {
        setError('网络似乎开了小差，请稍后重试');
      } finally {
        setLoading(false);
      }
    };

    void fetchResults();
  }, [query, selectedCategoryId, selectedLocation, reloadTick]);

  const categoryNameById = new Map(
    categories.map((category) => [String(category.id), category.name]),
  );
  const categoryFacets = Object.entries(facets?.categoryId || {});
  const locationFacets = Object.entries(facets?.location || {});

  return (
    <div className="min-h-screen bg-canvas flex flex-col text-ink">
      <Navbar />

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onLoginSuccess={handleLoginSuccess}
      />

      <main className="flex-1 pt-28 pb-20 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-10"
        >
          <Link
            to="/market"
            className="inline-flex items-center gap-1.5 text-sm text-ink-secondary hover:text-ink mb-5 transition-colors"
          >
            <ArrowLeft size={15} />
            返回集市
          </Link>

          <form onSubmit={handleSearchSubmit} className="relative max-w-2xl mb-7">
            <div className="flex items-center bg-surface rounded-full border border-line shadow-card p-1.5 focus-within:border-ink focus-within:ring-4 focus-within:ring-ink/5 transition-all">
              <Search size={17} className="text-ink-muted ml-3.5 mr-2.5 shrink-0" />
              <input
                type="text"
                value={inputValue}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => window.setTimeout(() => setShowSuggestions(false), 150)}
                onChange={(event) => {
                  setInputValue(event.target.value);
                  setShowSuggestions(true);
                }}
                placeholder="输入关键词，支持模糊搜索与拼写容错"
                className="flex-1 bg-transparent outline-none text-sm text-ink placeholder:text-ink-faint py-1.5"
              />
              {inputValue && (
                <button
                  type="button"
                  aria-label="清空搜索词"
                  onClick={() => setInputValue('')}
                  className="p-1.5 text-ink-muted hover:text-ink rounded-full mr-1"
                >
                  <X size={15} />
                </button>
              )}
              <button
                type="submit"
                className="px-5 py-2 bg-ink hover:bg-slate-800 text-white text-sm font-medium rounded-full transition-colors shrink-0"
              >
                搜索
              </button>
            </div>

            {showSuggestions && suggestions.length > 0 && (
              <ul className="absolute z-20 mt-2 w-full bg-surface rounded-2xl border border-line shadow-popover overflow-hidden divide-y divide-line/60">
                {suggestions.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseDown={() => {
                        setInputValue(item.title);
                        applyFilter({ q: item.title });
                      }}
                      className="w-full px-4 py-3 text-left hover:bg-canvas flex items-center justify-between text-sm transition-colors"
                    >
                      <span className="text-ink truncate">{item.title}</span>
                      {item.price !== undefined && (
                        <span className="text-accent-600 font-semibold ml-3 tabular-nums">
                          ¥{item.price}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </form>

          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              {query ? `“${query}” 的搜索结果` : '搜索闲置好物'}
            </h1>
            {!loading && query && (
              <span className="text-sm text-ink-muted tabular-nums">
                共找到 <span className="font-semibold text-ink">{products.length}</span> 件宝贝
              </span>
            )}
          </div>

          {(categoryFacets.length > 0 ||
            locationFacets.length > 0 ||
            selectedCategoryId ||
            selectedLocation) && (
            <div className="mt-5 flex flex-wrap gap-2 items-center">
              {categoryFacets.map(([categoryId, count]) => {
                const active = selectedCategoryId === Number(categoryId);
                return (
                  <button
                    key={`cat-${categoryId}`}
                    type="button"
                    onClick={() =>
                      applyFilter({ categoryId: active ? undefined : Number(categoryId) })
                    }
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-ink text-white border-ink'
                        : 'bg-surface text-ink-secondary border-line hover:border-ink'
                    }`}
                  >
                    <Tag size={12} />
                    <span>{categoryNameById.get(categoryId) || `分类 ${categoryId}`}</span>
                    <span className="opacity-70 tabular-nums">({count})</span>
                  </button>
                );
              })}
              {locationFacets.map(([location, count]) => {
                const active = selectedLocation === location;
                return (
                  <button
                    key={`loc-${location}`}
                    type="button"
                    onClick={() => applyFilter({ location: active ? '' : location })}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-accent-500 text-white border-accent-500'
                        : 'bg-surface text-ink-secondary border-line hover:border-accent-400'
                    }`}
                  >
                    <MapPin size={12} />
                    <span>{location}</span>
                    <span className="opacity-70 tabular-nums">({count})</span>
                  </button>
                );
              })}
              {(selectedCategoryId || selectedLocation) && (
                <button
                  type="button"
                  onClick={() => applyFilter({ categoryId: undefined, location: '' })}
                  className="text-xs font-medium text-ink-muted hover:text-accent-600 underline underline-offset-4 ml-1"
                >
                  清除筛选
                </button>
              )}
            </div>
          )}
        </motion.div>

        <AnimatePresence mode="wait">
          {loading ? (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-6"
            >
              {Array.from({ length: 8 }).map((_, index) => (
                <div
                  key={index}
                  className="bg-surface rounded-2xl overflow-hidden animate-pulse border border-line"
                >
                  <div className="aspect-[4/3] bg-sand" />
                  <div className="p-4 space-y-3">
                    <div className="h-4 bg-sand rounded-lg w-3/4" />
                    <div className="h-3 bg-sand rounded-lg w-full" />
                  </div>
                </div>
              ))}
            </motion.div>
          ) : error ? (
            <motion.div
              key="error"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-surface border border-line rounded-3xl flex flex-col items-center justify-center py-20 px-6 text-center"
            >
              <div className="w-14 h-14 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center mb-4">
                <PackageX size={28} />
              </div>
              <p className="text-ink-secondary mb-3 text-sm">{error}</p>
              <button
                type="button"
                onClick={() => setReloadTick((tick) => tick + 1)}
                className="px-5 py-2 rounded-full bg-ink text-white text-sm font-medium hover:bg-slate-800 transition-colors"
              >
                刷新试试
              </button>
            </motion.div>
          ) : products.length === 0 ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-surface border border-line rounded-3xl flex flex-col items-center justify-center py-20 px-6 text-center"
            >
              <div className="w-16 h-16 bg-sand rounded-2xl flex items-center justify-center mb-5 text-ink-muted">
                <Search size={28} />
              </div>
              <h3 className="text-lg font-bold text-ink mb-1.5">没有找到相关商品</h3>
              <p className="text-ink-secondary text-sm max-w-md mx-auto mb-7">
                换个关键词试试？或者先去集市看看大家最新发布的好物。
              </p>
              <Link
                to="/market"
                className="px-7 py-3 bg-ink text-white rounded-full text-sm font-medium hover:bg-slate-800 transition-colors inline-flex items-center gap-2"
              >
                <Sparkles size={16} />
                浏览全部好物
              </Link>
            </motion.div>
          ) : (
            <motion.div
              key="content"
              variants={containerVariants}
              initial="hidden"
              animate="show"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-6"
            >
              {products.map((product) => (
                <motion.div key={product.id} variants={itemVariants} layout>
                  <ProductCard product={mapToCardProduct(product)} onNeedLogin={handleNeedLogin} />
                </motion.div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <Footer />
    </div>
  );
};

export default SearchResults;
