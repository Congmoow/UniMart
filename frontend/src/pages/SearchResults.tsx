import { useEffect, useState, FC, FormEvent } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, PackageX, ArrowLeft, Sparkles, MapPin, Tag } from 'lucide-react';
import Navbar from '../components/Navbar';
import AuthModal from '../components/AuthModal';
import ProductCard from '../components/ProductCard';
import { productApi } from '../api';
import { getUserDisplayName } from '../lib/user-display';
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
    image:
      product.images?.[0]?.url ||
      'https://images.unsplash.com/photo-1545239351-1141bd82e8a6?auto=format&fit=crop&q=80&w=800',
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
      staggerChildren: 0.1,
      delayChildren: 0.2,
    },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 20, scale: 0.95 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring', stiffness: 100, damping: 15 },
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
    <div className="min-h-screen bg-slate-50 pb-20 font-sans text-slate-900">
      <Navbar />

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onLoginSuccess={handleLoginSuccess}
      />

      <div className="pt-32 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-10"
        >
          <Link
            to="/market"
            className="inline-flex items-center text-slate-500 hover:text-blue-600 mb-4 transition-colors"
          >
            <ArrowLeft size={16} className="mr-1" />
            返回市场
          </Link>

          <form onSubmit={handleSearchSubmit} className="relative max-w-xl mb-6">
            <div className="flex items-center bg-white rounded-full border border-slate-200 shadow-sm px-4 py-2">
              <Search size={18} className="text-slate-400 mr-2" />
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
                className="flex-1 bg-transparent outline-none text-sm text-slate-800"
              />
              <button
                type="submit"
                className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-full transition-colors"
              >
                搜索
              </button>
            </div>
            {showSuggestions && suggestions.length > 0 && (
              <ul className="absolute z-20 mt-2 w-full bg-white rounded-2xl border border-slate-200 shadow-lg overflow-hidden">
                {suggestions.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseDown={() => {
                        setInputValue(item.title);
                        applyFilter({ q: item.title });
                      }}
                      className="w-full px-4 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between text-sm"
                    >
                      <span className="text-slate-800 truncate">{item.title}</span>
                      {item.price !== undefined && (
                        <span className="text-blue-600 font-medium ml-3">¥{item.price}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </form>

          <div className="flex items-baseline gap-3">
            <h1 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-slate-900 to-slate-600">
              “{query}” 的搜索结果
            </h1>
            <span className="text-slate-400 font-medium">
              {!loading && `共找到 ${products.length} 件宝贝`}
            </span>
          </div>

          {(categoryFacets.length > 0 ||
            locationFacets.length > 0 ||
            selectedCategoryId ||
            selectedLocation) && (
            <div className="mt-4 flex flex-wrap gap-2 items-center">
              {categoryFacets.map(([categoryId, count]) => {
                const active = selectedCategoryId === Number(categoryId);
                return (
                  <button
                    key={`cat-${categoryId}`}
                    type="button"
                    onClick={() =>
                      applyFilter({ categoryId: active ? undefined : Number(categoryId) })
                    }
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                    }`}
                  >
                    <Tag size={12} />
                    <span>{categoryNameById.get(categoryId) || `分类 ${categoryId}`}</span>
                    <span className="opacity-75">({count})</span>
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
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300'
                    }`}
                  >
                    <MapPin size={12} />
                    <span>{location}</span>
                    <span className="opacity-75">({count})</span>
                  </button>
                );
              })}
              {(selectedCategoryId || selectedLocation) && (
                <button
                  type="button"
                  onClick={() => applyFilter({ categoryId: undefined, location: '' })}
                  className="text-xs text-slate-500 hover:text-blue-600 underline ml-1"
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
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6"
            >
              {[...Array(8)].map((_, index) => (
                <div
                  key={index}
                  className="bg-white rounded-2xl aspect-[3/4] animate-pulse shadow-sm border border-slate-100"
                />
              ))}
            </motion.div>
          ) : error ? (
            <motion.div
              key="error"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex flex-col items-center justify-center py-20 text-center"
            >
              <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full flex items-center justify-center mb-4">
                <PackageX size={32} />
              </div>
              <p className="text-slate-600 mb-2">{error}</p>
              <button
                type="button"
                onClick={() => setReloadTick((tick) => tick + 1)}
                className="text-blue-600 hover:underline"
              >
                刷新试试
              </button>
            </motion.div>
          ) : products.length === 0 ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex flex-col items-center justify-center py-20 text-center"
            >
              <div className="w-24 h-24 bg-gradient-to-br from-blue-50 to-indigo-50 rounded-full flex items-center justify-center mb-6 shadow-inner">
                <Search size={40} className="text-blue-400" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-2">没有找到相关商品</h3>
              <p className="text-slate-500 max-w-md mx-auto mb-8">
                换个关键词试试？或者看看现在的热门推荐。
              </p>
              <Link to="/market">
                <button className="px-8 py-3 bg-slate-900 text-white rounded-full hover:bg-slate-800 transition-all hover:shadow-lg flex items-center gap-2">
                  <Sparkles size={18} />
                  浏览全部好物
                </button>
              </Link>
            </motion.div>
          ) : (
            <motion.div
              key="content"
              variants={containerVariants}
              initial="hidden"
              animate="show"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6"
            >
              {products.map((product) => (
                <motion.div key={product.id} variants={itemVariants} layout>
                  <ProductCard product={mapToCardProduct(product)} onNeedLogin={handleNeedLogin} />
                </motion.div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

export default SearchResults;
