import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import AuthModal from '../components/AuthModal';
import Hero from '../components/Hero';
import ProductCard from '../components/ProductCard';
import {
  ArrowRight,
  Sparkles,
  Laptop,
  BookOpen,
  Coffee,
  Shirt,
  Dumbbell,
  ChevronRight,
  MapPin,
  Heart,
  MessageCircle,
  CheckCircle2,
  Tag,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { productApi } from '../api';
import { queryKeys } from '../lib/queryClient';
import { getUserDisplayName } from '../lib/user-display';
import { PRODUCT_IMAGE_FALLBACK } from '../lib/image-fallback';
import type { ProductListItem } from '@unimart/shared';

type CategoryIconComponent = React.ComponentType<{
  size?: number | string;
  className?: string;
}>;

const CosmeticsIcon: CategoryIconComponent = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {/* 口红管身 */}
    <rect x="7" y="14" width="10" height="7" rx="1.5" />
    {/* 中段金属环 */}
    <path d="M9 14v-3.5h6V14" />
    {/* 斜切膏体 */}
    <path d="M10 10.5V6.2c0-.45.25-.86.65-1.06l2.45-1.23a.65.65 0 0 1 .9.59v6" />
    {/* 底部高光装饰线 */}
    <path d="M9.5 17.5h5" />
  </svg>
);

interface CategoryTile {
  name: string;
  desc: string;
  icon: CategoryIconComponent;
  iconTone: string;
}

const CATEGORY_TILES: CategoryTile[] = [
  {
    name: '数码产品',
    desc: '手机 · 平板 · 外设',
    icon: Laptop,
    iconTone: 'bg-blue-50 text-blue-600 border-blue-100',
  },
  {
    name: '书籍教材',
    desc: '专业课 · 考研资料',
    icon: BookOpen,
    iconTone: 'bg-indigo-50 text-indigo-600 border-indigo-100',
  },
  {
    name: '生活用品',
    desc: '台灯 · 收纳 · 小家电',
    icon: Coffee,
    iconTone: 'bg-sky-50 text-sky-600 border-sky-100',
  },
  {
    name: '衣物鞋帽',
    desc: '潮搭 · 球鞋 · 配饰',
    icon: Shirt,
    iconTone: 'bg-violet-50 text-violet-600 border-violet-100',
  },
  {
    name: '美妆护肤',
    desc: '全新闲置 · 护肤彩妆',
    icon: CosmeticsIcon,
    iconTone: 'bg-rose-50 text-rose-500 border-rose-100',
  },
  {
    name: '运动器材',
    desc: '球拍 · 护具 · 健身',
    icon: Dumbbell,
    iconTone: 'bg-emerald-50 text-emerald-600 border-emerald-100',
  },
];

const QUICK_SELL_SAMPLES = [
  { title: '高数同济七版 + 课后习题全解', category: '书籍教材', price: '28' },
  { title: 'AirPods Pro 2 附原装充电线', category: '数码产品', price: '680' },
  { title: '小米米家护眼台灯 1S 九九新', category: '生活用品', price: '95' },
];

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

const mapToCardProduct = (product: ProductListItem): CardProduct => {
  const createdAt = product.createdAt ? new Date(product.createdAt) : null;

  const formatTime = (date: Date | null): string => {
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

  return {
    id: product.id,
    title: product.title,
    price: product.price,
    description: product.description || '',
    image: product.images?.[0]?.url || PRODUCT_IMAGE_FALLBACK,
    location: product.location || '校内',
    timeAgo: formatTime(createdAt),
    seller: {
      name: getUserDisplayName(product.seller, '同学'),
      avatar:
        product.seller?.avatar ||
        `https://api.dicebear.com/7.x/avataaars/svg?seed=${product.sellerId || product.id}`,
    },
  };
};

const Home: React.FC = () => {
  const navigate = useNavigate();
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [quickTitle, setQuickTitle] = useState<string>('');
  const [selectedSampleIndex, setSelectedSampleIndex] = useState<number>(0);

  const {
    data: latestProducts = [],
    isLoading: loading,
    error: queryError,
  } = useQuery<ProductListItem[]>({
    queryKey: queryKeys.products.latest(),
    queryFn: async () => {
      const res = await productApi.getLatest();
      if (!res.success) {
        throw new Error(res.message || '加载最新商品失败');
      }
      return res.data || [];
    },
  });

  const error = queryError instanceof Error ? queryError.message : '';

  const handleNeedLogin = () => {
    setShowAuthModal(true);
  };

  const handleLoginSuccess = () => {
    setShowAuthModal(false);
  };

  const activeSample = QUICK_SELL_SAMPLES[selectedSampleIndex] || QUICK_SELL_SAMPLES[0];
  const previewTitle = quickTitle.trim() || activeSample.title;

  const handleQuickPublish = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = quickTitle.trim();
    if (trimmed) {
      navigate(`/publish?title=${encodeURIComponent(trimmed)}`);
    } else {
      navigate('/publish');
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <Navbar />
      <Hero />

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onLoginSuccess={handleLoginSuccess}
      />

      {/* Clickable Campus Category Showcase */}
      <section className="py-10 bg-surface border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-lg font-bold text-ink tracking-tight">热门分类</h2>
              <span className="text-xs text-ink-muted hidden sm:inline">
                按校园常见场景快速挑选
              </span>
            </div>
            <Link
              to="/market"
              className="inline-flex items-center gap-1 text-xs font-semibold text-accent-600 hover:text-accent-700 transition-colors"
            >
              全部分类
              <ChevronRight size={14} />
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
            {CATEGORY_TILES.map(({ name, desc, icon: Icon, iconTone }) => (
              <Link
                key={name}
                to={`/market?category=${encodeURIComponent(name)}`}
                className="group flex flex-col justify-between p-4 rounded-2xl bg-canvas/80 hover:bg-surface border border-line hover:border-accent-300 hover:shadow-card hover:-translate-y-0.5 transition-all duration-200"
              >
                <div className="flex items-center justify-between mb-3">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-transform duration-200 group-hover:scale-105 ${iconTone}`}
                  >
                    <Icon size={18} />
                  </div>
                  <ChevronRight
                    size={14}
                    className="text-ink-faint group-hover:text-accent-500 group-hover:translate-x-0.5 transition-all"
                  />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-ink group-hover:text-accent-600 transition-colors">
                    {name}
                  </h3>
                  <p className="text-[11px] text-ink-muted mt-0.5 truncate">{desc}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Latest Arrivals */}
      <section className="py-14 lg:py-18 flex-1">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-9">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-accent-600 mb-1.5">
                Fresh Arrivals
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink">最新发布</h2>
              <p className="text-sm text-ink-secondary mt-1">看看同学们刚刚上架了什么宝藏好物</p>
            </div>
            <Link
              to="/market"
              className="hidden sm:inline-flex items-center gap-2 px-5 py-2.5 bg-surface border border-line hover:border-accent-400 text-ink hover:text-accent-600 text-sm font-medium rounded-full transition-all group"
            >
              查看全部
              <ArrowRight size={15} className="group-hover:translate-x-0.5 transition-transform" />
            </Link>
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
            ) : latestProducts.length === 0 ? (
              <div className="col-span-full bg-surface border border-line rounded-3xl py-16 px-6 text-center">
                <div className="w-12 h-12 rounded-2xl bg-sand text-ink-muted flex items-center justify-center mx-auto mb-3">
                  <Sparkles size={20} />
                </div>
                <p className="text-ink font-medium mb-1">暂时还没有商品</p>
                <p className="text-ink-muted text-sm mb-6">成为第一位分享校园好物的同学吧</p>
                <Link
                  to="/publish"
                  className="inline-flex items-center gap-2 px-6 py-2.5 bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold rounded-full transition-colors"
                >
                  去发布闲置
                </Link>
              </div>
            ) : (
              latestProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={mapToCardProduct(product)}
                  onNeedLogin={handleNeedLogin}
                />
              ))
            )}
          </div>

          <div className="mt-10 text-center sm:hidden">
            <Link
              to="/market"
              className="inline-flex items-center gap-2 px-6 py-3 bg-surface border border-line text-ink text-sm font-medium rounded-full"
            >
              查看全部
              <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </section>

      {/* Interactive Quick-Sell Section (Full-bleed editorial band, zero box-in-box clutter) */}
      <section className="relative bg-surface border-t border-line py-16 lg:py-20 overflow-hidden">
        <div className="absolute inset-y-0 right-0 w-1/2 bg-gradient-to-l from-accent-50/75 via-campus-50/35 to-transparent pointer-events-none" />
        <div className="absolute -bottom-32 right-1/4 w-96 h-96 bg-accent-100/50 rounded-full blur-3xl pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="grid lg:grid-cols-12 gap-12 lg:gap-10 items-center">
            {/* Left Interactive Input & Copy */}
            <div className="lg:col-span-6 space-y-6">
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-accent-600">
                  Quick Sell
                </p>
                <h2 className="text-3xl sm:text-4xl font-bold text-ink tracking-tight leading-tight">
                  把用不上的闲置，
                  <span className="block text-accent-600 mt-1">顺手交给下一位同学</span>
                </h2>
                <p className="text-sm sm:text-base text-ink-secondary leading-relaxed max-w-lg">
                  输入你想出手的物品名称即可一键带入发布页。校内实名同学直聊，当面验货零运费。
                </p>
              </div>

              <form
                onSubmit={handleQuickPublish}
                className="flex items-center bg-canvas border border-line rounded-full p-1.5 shadow-sm max-w-lg focus-within:bg-surface focus-within:border-accent-500 focus-within:ring-4 focus-within:ring-accent-500/10 transition-all"
              >
                <Tag size={16} className="text-ink-muted ml-3.5 shrink-0" />
                <input
                  type="text"
                  value={quickTitle}
                  onChange={(event) => setQuickTitle(event.target.value)}
                  placeholder="想出什么闲置？如：高数同济七版、AirPods..."
                  className="flex-1 bg-transparent px-3 py-2 text-sm text-ink placeholder:text-ink-faint outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold rounded-full shadow-sm shadow-accent-500/20 transition-all active:scale-[0.98] shrink-0"
                >
                  去发布
                  <ArrowRight size={15} />
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-ink-muted">试试填一个：</span>
                {QUICK_SELL_SAMPLES.map((sample, idx) => (
                  <button
                    key={sample.title}
                    type="button"
                    onClick={() => {
                      setSelectedSampleIndex(idx);
                      setQuickTitle(sample.title);
                    }}
                    className={`px-3 py-1 rounded-full border transition-colors ${
                      quickTitle === sample.title
                        ? 'bg-accent-50 border-accent-300 text-accent-700 font-medium'
                        : 'bg-canvas border-line text-ink-secondary hover:border-accent-300 hover:text-accent-600'
                    }`}
                  >
                    {sample.title.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>

            {/* Right Floating Live Listing Mockup */}
            <div className="lg:col-span-6 flex justify-center lg:justify-end">
              <div className="relative w-full max-w-[420px] py-4 sm:py-6">
                {/* Floating top-right favorite notification chip */}
                <div className="hidden sm:flex items-center gap-2 bg-surface border border-line rounded-full px-3.5 py-2 shadow-popover absolute -top-1 -right-3 z-20">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <Heart size={13} className="text-rose-500 fill-rose-500" />
                  <span className="text-xs font-medium text-ink">刚刚有同学收藏了你的闲置</span>
                </div>

                {/* Main Live Preview Product Card */}
                <div className="bg-surface border border-line rounded-3xl shadow-card-hover overflow-hidden transition-transform duration-300 lg:-rotate-1 hover:rotate-0">
                  <div className="relative h-44 bg-gradient-to-br from-accent-50 via-campus-50 to-accent-100/80 p-5 flex flex-col justify-between overflow-hidden">
                    <div className="absolute -right-8 -bottom-8 w-36 h-36 rounded-full bg-accent-200/45 blur-2xl" />
                    <div className="flex items-center justify-between relative z-10">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/95 text-xs font-semibold text-accent-600 shadow-sm border border-accent-100">
                        {activeSample.category}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50/95 text-[11px] font-semibold text-emerald-700 border border-emerald-200/80">
                        <CheckCircle2 size={12} />
                        实时上架预览
                      </span>
                    </div>

                    <div className="relative z-10 flex items-end justify-between">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/95 text-xs font-medium text-ink shadow-sm border border-line/80">
                        <MapPin size={11} className="text-accent-500" />
                        下沙校区
                      </span>
                      <span className="text-2xl font-extrabold text-accent-600 tabular-nums bg-white/95 px-3 py-1 rounded-2xl shadow-sm border border-accent-100">
                        ¥{activeSample.price}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-bold text-base text-ink line-clamp-1">{previewTitle}</h3>
                    </div>
                    <p className="text-xs text-ink-secondary leading-relaxed line-clamp-1">
                      支持图书馆 / 教学楼当面验货，成色如图，爽快可小刀。
                    </p>
                    <div className="pt-3 border-t border-line flex items-center justify-between text-xs text-ink-muted">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-accent-100 text-accent-700 font-bold flex items-center justify-center text-[11px]">
                          你
                        </div>
                        <span className="text-ink-secondary font-medium">我的闲置 · 刚刚发布</span>
                      </div>
                      <span className="text-accent-600 font-medium">在售中</span>
                    </div>
                  </div>
                </div>

                {/* Floating bottom-left live inquiry bubble */}
                <div className="mt-3 sm:mt-0 sm:absolute sm:-bottom-2 sm:-left-6 z-20 bg-surface border border-line rounded-2xl px-4 py-3 shadow-popover flex items-center gap-3 max-w-[300px]">
                  <div className="w-8 h-8 rounded-full bg-accent-500 text-white flex items-center justify-center shrink-0">
                    <MessageCircle size={15} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-ink">本校同学发来私信</p>
                    <p className="text-xs text-ink-secondary truncate">
                      “这个还在吗？下课去图书馆自提！”
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
};

export default Home;
