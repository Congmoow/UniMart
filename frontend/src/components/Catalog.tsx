import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Slider from 'rc-slider';
import 'rc-slider/assets/index.css';
import '../styles/catalog.css';
import {
  ArrowLeft,
  BookOpen,
  Dumbbell,
  Grid2X2,
  Laptop,
  Layers,
  LayoutGrid,
  List,
  Search,
  Shirt,
  SlidersHorizontal,
  Sofa,
  Sparkles,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { productApi } from '../api';
import { queryKeys } from '../lib/queryClient';
import { sortCategoriesByPublishOrder } from '../lib/product-categories';
import { routeId } from '../lib/route-id';
import { campuses, toCard } from '../lib/product-display';
import Navbar from './Navbar';
import Footer from './Footer';
import AuthModal from './AuthModal';
import ProductCard from './ProductCard';
import { Notice, Skeletons } from './Surface';
import bookstall from '../assets/campus/bookstall.webp';

const icons: Record<string, LucideIcon> = {
  全部: LayoutGrid,
  数码产品: Laptop,
  书籍教材: BookOpen,
  生活用品: Sofa,
  衣物鞋帽: Shirt,
  美妆护肤: Sparkles,
  运动器材: Dumbbell,
};
const sorts = [
  ['latest', '最新发布'],
  ['priceAsc', '价格最低'],
  ['priceDesc', '价格最高'],
  ['viewDesc', '浏览最多'],
];
type Filters = Record<string, string | undefined>;
function positive(value: string | null) {
  if (!value || !/^\d+(?:\.\d{1,2})?$/.test(value)) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function KeywordBox({ word, onSubmit }: { word: string; onSubmit: (q: string) => void }) {
  const [draft, setDraft] = useState(word);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setTerm(draft.trim()), 200);
    return () => clearTimeout(timer);
  }, [draft]);
  const { data = [] } = useQuery({
    queryKey: ['suggestions', term],
    enabled: open && term !== '' && term !== word,
    queryFn: async () => {
      const response = await productApi.getSuggestions(term, 6);
      return response.success ? (response.data ?? []) : [];
    },
  });
  function submit(q: string) {
    setOpen(false);
    setDraft(q);
    onSubmit(q.trim());
  }
  return (
    <form
      className="catalog-search"
      role="search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        submit(draft);
      }}
    >
      <div className="keyword-control">
        <Search size={19} />
        <input
          type="search"
          aria-label="搜索商品"
          autoComplete="off"
          value={draft}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setDraft(e.target.value);
            setOpen(true);
          }}
          placeholder="输入商品名或关键词"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
        />
        {draft && (
          <button
            type="button"
            aria-label="清空搜索词"
            onClick={() => {
              setDraft('');
              setOpen(false);
            }}
          >
            <X size={17} />
          </button>
        )}
        <button className="action primary" type="submit">
          搜索
        </button>
      </div>
      {open && term === draft.trim() && term !== word && term && data.length > 0 && (
        <div className="nav-pop suggestions">
          {data.map((s) => (
            <button type="button" key={s.id} onClick={() => submit(s.title)}>
              <Search size={16} />
              <span className="flex-1 truncate">{s.title}</span>
              {s.price != null && <b>¥{s.price}</b>}
            </button>
          ))}
        </div>
      )}
    </form>
  );
}

function PriceFilter({
  min,
  max,
  apply,
}: {
  min?: number;
  max?: number;
  apply: (v: Filters, replace?: boolean) => void;
}) {
  const [low, setLow] = useState(min?.toString() ?? '');
  const [high, setHigh] = useState(max?.toString() ?? '');
  const [err, setErr] = useState('');
  const [range, setRange] = useState<number[]>([
    Math.min(1000, min ?? 0),
    Math.min(1000, max ?? 1000),
  ]);
  useEffect(() => {
    const [a, b] = range;
    if (a === Math.min(1000, min ?? 0) && b === Math.min(1000, max ?? 1000)) return;
    const timer = setTimeout(
      () => apply({ min: a ? String(a) : undefined, max: b < 1000 ? String(b) : undefined }, true),
      230,
    );
    return () => clearTimeout(timer);
  }, [range, min, max, apply]);
  return (
    <form
      className="price-filter"
      onSubmit={(e) => {
        e.preventDefault();
        if (high && (Number(high) <= 0 || Number(high) < Number(low))) {
          setErr('最高价应大于零，且不低于最低价');
          return;
        }
        setErr('');
        apply({ min: low || undefined, max: high || undefined });
      }}
    >
      <h3>价格区间</h3>
      <div className="price-inputs">
        <input
          aria-label="最低价"
          type="number"
          min="0"
          step="0.01"
          value={low}
          onChange={(e) => setLow(e.target.value)}
          placeholder="¥ 最低价"
        />
        <span>–</span>
        <input
          aria-label="最高价"
          type="number"
          min="0"
          step="0.01"
          value={high}
          onChange={(e) => setHigh(e.target.value)}
          placeholder="¥ 最高价"
        />
      </div>
      {err && (
        <p role="alert" className="text-xs text-rose-700">
          {err}
        </p>
      )}
      <div className="mx-2 mt-5">
        <Slider
          range
          min={0}
          max={1000}
          step={10}
          allowCross={false}
          value={range}
          ariaLabelForHandle={['最低价格', '最高价格']}
          onChange={(value) => {
            if (!Array.isArray(value)) return;
            const [a, b] = value;
            setRange([a, Math.max(10, b)]);
            setLow(a ? String(a) : '');
            setHigh(b < 1000 ? String(Math.max(10, b)) : '');
            setErr('');
          }}
        />
      </div>
      <div className="mb-4 mt-1 flex justify-between text-xs text-ink-muted">
        <span>¥0</span>
        <span>¥1000+</span>
      </div>
      <button type="submit" className="action primary w-full">
        应用价格
      </button>
    </form>
  );
}

export default function Catalog({ search = false }: { search?: boolean }) {
  const [params, setParams] = useSearchParams();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [login, setLogin] = useState(false);
  const word = search ? (params.get('q') ?? '').trim() : '';
  const category = params.get('category')?.trim();
  const campus = params.get('location') || '';
  const sort = sorts.some(([value]) => value === params.get('sort'))
    ? params.get('sort')!
    : 'latest';
  const min = positive(params.get('min')),
    max = positive(params.get('max'));
  const rows = params.get('view') === 'list';
  const categories = useQuery({
    queryKey: queryKeys.products.categories(),
    queryFn: async () => {
      const res = await productApi.getCategories();
      if (!res.success) throw Error('分类加载失败');
      return sortCategoriesByPublishOrder(res.data ?? []);
    },
  });
  const cats = categories.data ?? [];
  const requestedId = params.get('categoryId');
  const categoryId = routeId(requestedId) ?? cats.find((c) => c.name === category)?.id;
  const categoryMissing =
    !!(category || requestedId) &&
    (!categoryId || (categories.isSuccess && !cats.some((c) => c.id === categoryId)));
  const selected = cats.find((c) => c.id === categoryId)?.name ?? category;
  const filterCount = [categoryId || category || requestedId, campus, min || max].filter(
    Boolean,
  ).length;
  const change = (updates: Filters, replace = false) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace });
  };
  const request = {
    sort,
    size: 20,
    ...(categoryId ? { categoryId } : {}),
    ...(campus ? { location: campus } : {}),
    ...(word ? { keyword: word } : {}),
    ...(min ? { minPrice: min } : {}),
    ...(max ? { maxPrice: max } : {}),
  };
  const ready = (!search || !!word) && !categoryMissing;
  const invalidPrices = min !== undefined && max !== undefined && min > max;
  const results = useInfiniteQuery({
    queryKey: queryKeys.products.list(request),
    enabled: ready && !invalidPrices,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const r = await productApi.getList({ ...request, page: pageParam });
      if (!r.success || !r.data) throw new Error(r.message || '商品加载失败');
      return r.data;
    },
    getNextPageParam: (last, pages) => (pages.length < last.totalPages ? pages.length : undefined),
  });
  const pages = results.data?.pages ?? [];
  const items = Array.from(
    new Map(
      pages
        .flatMap((p) => p.content)
        .filter(
          (x) => x.status === 'ON_SALE' && (!min || x.price >= min) && (!max || x.price <= max),
        )
        .map((x) => [x.id, x]),
    ).values(),
  );
  const facets = pages[0]?.facets;
  const activeLocation = [
    ...new Set([...campuses, ...Object.keys(facets?.location ?? {}), campus].filter(Boolean)),
  ];
  const clear = () =>
    change({
      categoryId: undefined,
      category: undefined,
      location: undefined,
      min: undefined,
      max: undefined,
    });
  const summary = results.hasNextPage
    ? `已展示 ${items.length} / ${pages[0].totalElements} 件`
    : `共 ${items.length} 件在售闲置`;
  return (
    <div className="um-shell">
      <Navbar />
      <main className="page-main page-width catalog">
        <aside className="catalog-side paper" aria-label="商品筛选">
          <img src={bookstall} className="catalog-art" alt="" />
          <div className="catalog-cats flex-1" data-testid="marketplace-category-bar">
            <h2>商品分类</h2>
            <div className="grid grid-cols-4 flex-wrap" data-testid="marketplace-category-list">
              {[{ id: 0, name: '全部' }, ...cats].map((c) => {
                const Icon = icons[c.name] || Layers;
                const count = facets?.categoryId?.[String(c.id)];
                return (
                  <button
                    type="button"
                    aria-label={c.name}
                    className={c.name.length > 8 ? 'long-category' : undefined}
                    key={c.id}
                    aria-pressed={!categoryMissing && (categoryId ?? 0) === c.id}
                    onClick={() =>
                      change({ categoryId: c.id ? String(c.id) : undefined, category: undefined })
                    }
                  >
                    <Icon size={19} />
                    {c.name}
                    {count != null && <small>{count}</small>}
                  </button>
                );
              })}
            </div>
            {categories.isError && (
              <button className="text-action" onClick={() => void categories.refetch()}>
                重新加载分类
              </button>
            )}
          </div>
          <div className={`catalog-more ${filtersOpen ? 'open' : ''}`} id="extra-filters">
            <fieldset>
              <legend>所在校区</legend>
              {['', ...activeLocation].map((place) => (
                <label key={place}>
                  <input
                    type="radio"
                    name="campus"
                    checked={campus === place}
                    onChange={() => change({ location: place })}
                  />
                  {place || '全部校区'}
                  {facets?.location?.[place] != null && <small>{facets.location[place]}</small>}
                </label>
              ))}
            </fieldset>
            <PriceFilter key={`${min}-${max}`} min={min} max={max} apply={change} />
            {filterCount > 0 && (
              <button type="button" className="text-action w-full mt-2" onClick={clear}>
                清除筛选
              </button>
            )}
            <button
              className="close-filters action tonal"
              type="button"
              onClick={() => setFiltersOpen(false)}
            >
              查看结果
            </button>
          </div>
        </aside>
        <section className="catalog-main">
          {search && <KeywordBox key={word} word={word} onSubmit={(q) => change({ q })} />}
          <div className="catalog-title">
            <h1 className="um-title">
              {search ? (word ? `“${word}” 的搜索结果` : '搜索闲置好物') : '发现好物'}
            </h1>
            {ready && !results.isPending && !results.isError && (
              <span aria-live="polite">{summary}</span>
            )}
            {search && (
              <Link className="text-action" to="/market">
                <ArrowLeft size={16} />
                返回集市
              </Link>
            )}
          </div>
          <div className="catalog-toolbar">
            <div className="sort-options">
              {sorts.map(([k, n]) => (
                <button
                  type="button"
                  key={k}
                  aria-pressed={sort === k}
                  onClick={() => change({ sort: k === 'latest' ? undefined : k })}
                >
                  {n}
                </button>
              ))}
            </div>
            <select
              aria-label="排序方式"
              className="sort-select"
              value={sort}
              onChange={(e) => change({ sort: e.target.value })}
            >
              {sorts.map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="more-filters"
              aria-expanded={filtersOpen}
              aria-controls="extra-filters"
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              <SlidersHorizontal size={16} />
              筛选{filterCount > 0 ? ' · ' + filterCount : ''}
            </button>
            <div className="layout-switch">
              <button
                aria-label="网格视图"
                aria-pressed={!rows}
                onClick={() => change({ view: undefined }, true)}
              >
                <Grid2X2 size={18} />
              </button>
              <button
                aria-label="列表视图"
                aria-pressed={rows}
                onClick={() => change({ view: 'list' }, true)}
              >
                <List size={19} />
              </button>
            </div>
          </div>
          {filterCount > 0 && (
            <div className="active-filters">
              {(categoryId || category || requestedId) && (
                <button onClick={() => change({ categoryId: undefined, category: undefined })}>
                  {selected || '已选分类'}
                  <X size={13} />
                </button>
              )}
              {campus && (
                <button onClick={() => change({ location: undefined })}>
                  {campus}
                  <X size={13} />
                </button>
              )}
              {(min || max) && (
                <button onClick={() => change({ min: undefined, max: undefined })}>
                  ¥{min ?? 0} – {max ?? '不限'}
                  <X size={13} />
                </button>
              )}
              <button className="text-action" onClick={clear}>
                清空条件
              </button>
            </div>
          )}
          <div className={rows ? 'goods-grid row-list' : 'goods-grid'}>
            {search && !word ? (
              <Notice
                title="想找点什么？"
                action={
                  <Link to="/market" className="action primary">
                    去集市看看
                  </Link>
                }
              >
                试试搜索教材、相机或自行车。
              </Notice>
            ) : invalidPrices ? (
              <Notice
                error
                title="请检查价格区间"
                action={
                  <button
                    className="action"
                    onClick={() => change({ min: undefined, max: undefined })}
                  >
                    清空价格
                  </button>
                }
              >
                最低价不能高于最高价。
              </Notice>
            ) : categoryMissing && !categories.isPending ? (
              <Notice
                title={categories.isError ? '暂时无法读取分类' : '这个分类已不可用'}
                retry={categories.isError ? () => void categories.refetch() : undefined}
                action={
                  <button
                    className="action"
                    onClick={() => change({ category: undefined, categoryId: undefined })}
                  >
                    查看全部分类
                  </button>
                }
              />
            ) : results.isPending ? (
              <Skeletons count={6} />
            ) : results.isError && !pages.length ? (
              <Notice title="商品暂时无法加载" retry={() => void results.refetch()}>
                筛选条件已保留。
              </Notice>
            ) : !items.length && !results.hasNextPage ? (
              <Notice
                title={min || max ? '没有符合当前价格区间的商品' : '没有找到合适的商品'}
                action={
                  filterCount ? (
                    <button className="action" onClick={clear}>
                      重置筛选
                    </button>
                  ) : (
                    <Link to="/market" className="action">
                      查看全部商品
                    </Link>
                  )
                }
              >
                换个关键词、校区或分类再试。
              </Notice>
            ) : (
              items.map((p) => (
                <ProductCard
                  key={p.id}
                  product={toCard(p)}
                  compact={rows}
                  onNeedLogin={() => setLogin(true)}
                />
              ))
            )}
          </div>
          {results.hasNextPage && (
            <div className="flex justify-center mt-7">
              <button
                type="button"
                disabled={results.isFetchingNextPage}
                className="action"
                onClick={() => void results.fetchNextPage()}
              >
                {results.isFetchingNextPage
                  ? '正在加载…'
                  : results.isFetchNextPageError
                    ? '加载失败，重试'
                    : '加载更多商品'}
              </button>
            </div>
          )}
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
