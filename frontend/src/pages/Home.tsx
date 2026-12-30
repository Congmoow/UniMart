import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ChevronRight, ChevronDown, MapPin } from 'lucide-react';
import Hero from '../components/Hero';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import ProductCard from '../components/ProductCard';
import AuthModal from '../components/AuthModal';
import { Notice, Skeletons } from '../components/Surface';
import { queryKeys } from '../lib/queryClient';
import { toCard, campuses } from '../lib/product-display';
import { productApi } from '../api';
import { categoryArt } from '../lib/category-art';
import plane from '../assets/campus/publish.webp';
import cat from '../assets/campus/listings.webp';

const categories = Array.from(categoryArt);
const ideas = [
  '高数同济七版 + 课后习题全解',
  'AirPods Pro 2 附原装充电线',
  '小米米家护眼台灯 1S 九九新',
];

export default function Home() {
  const navigate = useNavigate();
  const [login, setLogin] = useState(false);
  const [title, setTitle] = useState('');
  const [params, setParams] = useSearchParams();
  const campus = campuses.find((c) => c === params.get('location')) ?? '';
  const setCampus = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('location', value);
    else next.delete('location');
    setParams(next, { replace: true });
  };
  const latest = useQuery({
    queryKey: campus
      ? queryKeys.products.list({ location: campus, home: true })
      : queryKeys.products.latest(),
    queryFn: async () => {
      if (campus) {
        const r = await productApi.getList({ location: campus, page: 0, size: 8, sort: 'latest' });
        if (!r.success) throw new Error(r.message || '加载商品失败');
        return r.data?.content ?? [];
      }
      const r = await productApi.getLatest();
      if (!r.success) throw new Error(r.message || '加载商品失败');
      return r.data ?? [];
    },
  });
  const products = (latest.data ?? []).filter((p) => p.status === 'ON_SALE');
  const marketUrl = campus ? '/market?location=' + encodeURIComponent(campus) : '/market';
  return (
    <div className="um-shell home-page">
      <Navbar />
      <main>
        <Hero />
        <nav aria-label="热门分类" className="page-width home-categories">
          {categories.map(([name, image]) => (
            <Link
              key={name}
              to={
                '/market?category=' +
                encodeURIComponent(name) +
                (campus ? '&location=' + encodeURIComponent(campus) : '')
              }
            >
              <img src={image} alt="" width={150} height={116} />
              <span>{name}</span>
            </Link>
          ))}
        </nav>
        <section className="page-width arrivals">
          <header className="section-heading">
            <h2>最新发布</h2>
            <label className="campus-picker">
              <MapPin size={15} />
              <select
                aria-label="选择校区"
                value={campus}
                onChange={(e) => setCampus(e.target.value)}
              >
                <option value="">全部校区</option>
                {campuses.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
              <ChevronDown size={15} />
            </label>
            <Link className="text-action ml-auto" to={marketUrl}>
              查看全部
              <ChevronRight size={17} />
            </Link>
          </header>
          <div className="goods-grid">
            {latest.isLoading ? (
              <Skeletons />
            ) : latest.isError ? (
              <Notice title="暂时无法加载新商品" retry={() => void latest.refetch()}>
                请检查网络后重试。
              </Notice>
            ) : products.length ? (
              products.map((p) => (
                <ProductCard key={p.id} product={toCard(p)} onNeedLogin={() => setLogin(true)} />
              ))
            ) : (
              <Notice
                title={campus ? '这个校区暂时没有在售商品' : '暂时还没有商品'}
                action={
                  campus ? (
                    <button className="action" onClick={() => setCampus('')}>
                      查看全部校区
                    </button>
                  ) : (
                    <Link className="action primary" to="/publish">
                      发布第一件闲置
                    </Link>
                  )
                }
              />
            )}
          </div>
        </section>
        <section className="sell-band">
          <div className="page-width sell-inner">
            <img src={cat} alt="" loading="lazy" />
            <div>
              <h2>你的闲置，刚好有人需要</h2>
              <p>先填个标题，下一步再补照片和价格。</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  navigate(
                    title.trim()
                      ? '/publish?title=' + encodeURIComponent(title.trim())
                      : '/publish',
                  );
                }}
              >
                <input
                  type="text"
                  aria-label="闲置标题"
                  maxLength={200}
                  placeholder="想出售什么？"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
                <button type="submit" className="action primary">
                  去发布
                  <ArrowRight size={16} />
                </button>
              </form>
              <div className="sell-examples">
                <span>试试</span>
                {ideas.map((x) => (
                  <button key={x} aria-pressed={title === x} onClick={() => setTitle(x)}>
                    {x.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
            <img src={plane} alt="" loading="lazy" />
          </div>
        </section>
      </main>
      <Footer />
      <AuthModal
        isOpen={login}
        onClose={() => setLogin(false)}
        onLoginSuccess={() => setLogin(false)}
      />
    </div>
  );
}
