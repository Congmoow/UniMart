import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Edit3, Eye, Plus, Search, Trash2 } from 'lucide-react';
import type { Category, ProductListItem, ProductWithDetails } from '@unimart/shared';
import { userApi, productApi } from '../api';
import { confirmAction, notify } from '../lib/notify';
import { appQueryClient, queryKeys } from '../lib/queryClient';
import { productState, relativeTime } from '../lib/product-display';
import { handleProductImageError, PRODUCT_IMAGE_FALLBACK } from '../lib/image-fallback';
import AccountLayout, { AccountHeading } from '../components/AccountLayout';
import { Notice } from '../components/Surface';
import EditProductModal from '../components/EditProductModal';
import cat from '../assets/campus/listings.webp';

const filters = [
  ['ALL', '全部'],
  ['ON_SALE', '在售'],
  ['RESERVED', '已预订'],
  ['SOLD', '已售出'],
];
const limit = 100;
export default function MyProducts() {
  const [items, setItems] = useState<ProductListItem[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [params, setParams] = useSearchParams();
  // 输入框与状态按钮同步更新。路由切换仍在排队时，下一次输入也带上刚刚选中的条件。
  const [status, setStatus] = useState(
    () => filters.find(([value]) => value === params.get('status'))?.[0] ?? 'ALL',
  );
  const [text, setText] = useState(() => params.get('q') ?? '');
  const applyFilter = (nextStatus: string, keyword: string) => {
    setStatus(nextStatus);
    setText(keyword);
    const next = new URLSearchParams(params);
    if (nextStatus === 'ALL') next.delete('status');
    else next.set('status', nextStatus);
    if (keyword) next.set('q', keyword);
    else next.delete('q');
    setParams(next, { replace: true });
  };
  const [edit, setEdit] = useState<ProductWithDetails | null>(null);
  const [processing, setProcessing] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offset, setOffset] = useState(0);
  const [more, setMore] = useState(false);
  const request = useRef(0);
  const navigate = useNavigate();
  const fetchPage = async (filter: string, start = 0) => {
    const stamp = ++request.current;
    setLoading(true);
    setError('');
    if (!start) {
      setItems([]);
      setMore(false);
      setOffset(0);
    }
    try {
      // 已预订只提供本地筛选，继续从全部商品中分页读取。
      const state = filter === 'ALL' || filter === 'RESERVED' ? undefined : filter;
      const response = await userApi.getMyProducts(state, { limit, offset: start });
      if (stamp !== request.current) return;
      if (!response.success) throw Error();
      const page = response.data ?? [];
      setItems((prev) => (start ? [...prev, ...page] : page));
      setOffset(start + page.length);
      setMore(page.length === limit);
    } catch {
      if (stamp === request.current) setError('商品加载失败，暂时无法查看这批商品。');
    } finally {
      if (stamp === request.current) setLoading(false);
    }
  };
  useEffect(() => {
    const version = request;
    void fetchPage(status);
    return () => {
      version.current++;
    };
  }, [status]);
  useEffect(() => {
    let alive = true;
    void productApi
      .getCategories()
      .then((r) => {
        if (alive && r.success) setCats(r.data ?? []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const visible = items.filter(
    (p) =>
      p.status !== 'DELETED' &&
      (status === 'ALL' || p.status === status) &&
      p.title.toLowerCase().includes(text.trim().toLowerCase()),
  );
  const invalidate = () => {
    void appQueryClient.invalidateQueries({ queryKey: queryKeys.products.all });
    void appQueryClient.invalidateQueries({ queryKey: queryKeys.favorites.all });
  };
  const take = async (p: ProductListItem, action: 'edit' | 'delete' | 'toggle') => {
    if (processing) return;
    const removing = action === 'delete';
    if (action !== 'edit' && p.status === 'RESERVED') return;
    const statusAfter = p.status === 'ON_SALE' ? 'SOLD' : 'ON_SALE';
    const label = removing ? '删除商品' : statusAfter === 'SOLD' ? '标记为已售出' : '重新上架';
    if (
      action !== 'edit' &&
      !(await confirmAction({
        title: label + '？',
        description:
          '「' +
          p.title +
          '」' +
          (removing
            ? '将从列表移除，删除后无法恢复。'
            : statusAfter === 'SOLD'
              ? '将从在售列表移除。'
              : '将重新出现在集市。'),
        confirmText: removing ? '确认删除' : label,
        tone: removing ? 'danger' : 'primary',
      }))
    )
      return;
    setProcessing(p.id);
    try {
      if (action === 'edit') {
        const result = await productApi.getDetail(p.id);
        if (!result.success || !result.data) throw Error('无法载入商品详情');
        setEdit(result.data);
        return;
      }
      const r = removing
        ? await productApi.delete(p.id)
        : await productApi.updateStatus(p.id, statusAfter);
      if (!r.success) throw Error(r.message);
      invalidate();
      notify.success(removing ? '商品已删除' : '商品状态已更新');
      if (removing || status !== 'ALL') await fetchPage(status);
      else
        setItems((old) =>
          old.map((row) => (row.id === p.id ? { ...row, status: statusAfter } : row)),
        );
    } catch {
      notify.error('操作失败，请刷新商品状态后重试');
    } finally {
      setProcessing(null);
    }
  };
  return (
    <AccountLayout area="我的发布">
      <AccountHeading title="我的发布" summary="管理在售商品和校园交接。" image={cat} />
      <section className="paper account-paper">
        <div className="manage-search">
          <label>
            <Search size={18} />
            <input
              aria-label="搜索商品标题"
              value={text}
              onChange={(e) => applyFilter(status, e.target.value)}
              placeholder="在已加载商品中查找"
            />
          </label>
          <Link to="/publish" className="action primary">
            <Plus size={17} />
            发布新商品
          </Link>
        </div>
        <div className="tab-line">
          {filters.map(([k, n]) => (
            <button
              key={k}
              aria-pressed={k === status}
              onClick={() => {
                applyFilter(k, text);
              }}
            >
              {n}
            </button>
          ))}
        </div>
        {loading && !items.length ? (
          <Notice title="正在读取商品" busy />
        ) : error ? (
          <Notice title={error} retry={() => void fetchPage(status, offset)} />
        ) : (
          !visible.length && (
            <Notice
              title={
                text || status !== 'ALL' ? '已加载商品中没有符合条件的结果' : '你还没有发布商品'
              }
              action={
                text ? (
                  <button className="action" onClick={() => applyFilter(status, '')}>
                    清空关键词
                  </button>
                ) : status === 'ALL' ? (
                  <Link className="action" to="/publish">
                    发布闲置
                  </Link>
                ) : undefined
              }
            />
          )
        )}
        <div className="manage-list">
          {visible.map((p) => (
            <article key={p.id}>
              <button
                onClick={() => navigate('/product/' + p.id, { state: { listing: true } })}
                className="purchase-line text-left"
              >
                <img
                  src={p.images?.[0]?.url || PRODUCT_IMAGE_FALLBACK}
                  onError={handleProductImageError}
                  alt=""
                />
                <div>
                  <span
                    className={
                      p.status === 'ON_SALE'
                        ? 'tag green'
                        : p.status === 'RESERVED'
                          ? 'tag orange'
                          : 'tag'
                    }
                  >
                    {productState(p.status)}
                  </span>
                  <h3>{p.title}</h3>
                  <span>
                    <Eye size={15} />
                    {p.viewCount ?? 0} 次浏览 · {relativeTime(p.createdAt)}
                  </span>
                </div>
                <strong className="price">¥{p.price}</strong>
              </button>
              <div className="row-actions">
                {p.status === 'RESERVED' ? (
                  <Link className="action small tonal" to="/my-orders?role=SELL">
                    查看卖出订单
                  </Link>
                ) : (
                  <>
                    <button
                      type="button"
                      className="round-action"
                      disabled={!!processing}
                      aria-label={'删除 ' + p.title}
                      onClick={() => void take(p, 'delete')}
                    >
                      <Trash2 size={17} />
                    </button>
                    <button
                      disabled={!!processing}
                      className="action small"
                      onClick={() => void take(p, 'toggle')}
                    >
                      {p.status === 'ON_SALE' ? '标记已售' : '重新上架'}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="action tonal small"
                  disabled={!!processing}
                  onClick={() => void take(p, 'edit')}
                >
                  <Edit3 size={15} />
                  编辑
                </button>
              </div>
            </article>
          ))}
        </div>
        {more && !error && (
          <button
            disabled={loading}
            className="action mt-4 w-full"
            onClick={() => void fetchPage(status, offset)}
          >
            {loading ? '加载中…' : '加载更多商品'}
          </button>
        )}
      </section>
      {edit && (
        <EditProductModal
          product={edit}
          isOpen
          categories={cats}
          onClose={() => setEdit(null)}
          onSave={async (data) => {
            const res = await productApi.update(edit.id, data);
            if (!res.success) throw Error(res.message || '商品更新失败');
            invalidate();
            notify.success('修改已保存');
            await fetchPage(status);
          }}
        />
      )}
    </AccountLayout>
  );
}
