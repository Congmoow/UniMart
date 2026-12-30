import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Heart } from 'lucide-react';
import { favoriteApi } from '../api';
import { useAuthSession } from '../lib/auth';
import { queryKeys } from '../lib/queryClient';
import { notify } from '../lib/notify';
import { toCard } from '../lib/product-display';
import AccountLayout, { AccountHeading } from '../components/AccountLayout';
import ProductCard, { invalidateFavoriteIdsCache } from '../components/ProductCard';
import { Notice, Skeletons } from '../components/Surface';
import books from '../assets/campus/books.webp';

export default function MyFavorites() {
  const { user } = useAuthSession();
  const [params, setParams] = useSearchParams();
  const filter =
    params.get('status') === 'ON_SALE'
      ? '可购买'
      : params.get('status') === 'UNAVAILABLE'
        ? '暂不可买'
        : '全部';
  const setFilter = (tab: string) =>
    setParams(tab === '全部' ? {} : { status: tab === '可购买' ? 'ON_SALE' : 'UNAVAILABLE' }, {
      replace: true,
    });
  const [undo, setUndo] = useState<{ id: number; title: string } | null>(null);
  const client = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: queryKeys.favorites.mine(user?.id ?? 0),
    enabled: !!user,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const res = await favoriteApi.listMy({ limit: 50, offset: pageParam });
      if (!res.success) throw Error(res.message);
      return res.data ?? [];
    },
    getNextPageParam: (last, _, offset) => (last.length === 50 ? offset + last.length : undefined),
  });
  const all = query.data?.pages.flat().map((f) => f.product) ?? [];
  const visible = all.filter(
    (p) =>
      filter === '全部' || (filter === '可购买' ? p.status === 'ON_SALE' : p.status !== 'ON_SALE'),
  );
  const change = useMutation({
    mutationFn: async ({ id, restore }: { id: number; title: string; restore?: boolean }) => {
      const res = restore ? await favoriteApi.add(id) : await favoriteApi.remove(id);
      if (!res.success) throw Error(res.message);
    },
    onSuccess: async (_, v) => {
      invalidateFavoriteIdsCache();
      setUndo(v.restore ? null : v);
      await client.invalidateQueries({ queryKey: queryKeys.favorites.all });
    },
    onError: () => notify.error('未能更新收藏，请稍后重试'),
  });
  return (
    <AccountLayout area="我的收藏">
      <AccountHeading title="我的收藏" summary="把想比较的好物留在这里。" image={books} />
      <div className="account-paper paper">
        <div className="tab-line mb-5">
          {['全部', '可购买', '暂不可买'].map((tab) => (
            <button key={tab} aria-pressed={filter === tab} onClick={() => setFilter(tab)}>
              {tab}
            </button>
          ))}
        </div>
        {undo && (
          <div className="hint mb-5 items-center" role="status">
            <span className="flex-1 truncate">已取消收藏「{undo.title}」</span>
            <button
              className="text-action"
              disabled={change.isPending}
              onClick={() => change.mutate({ ...undo, restore: true })}
            >
              撤销
            </button>
          </div>
        )}
        {query.isError && !all.length ? (
          <Notice title="无法加载收藏" retry={() => void query.refetch()} />
        ) : query.isLoading ? (
          <div className="goods-grid">
            <Skeletons count={3} />
          </div>
        ) : !visible.length ? (
          <Notice
            title={all.length ? '已加载的收藏中没有符合条件的商品' : '还没有收藏商品'}
            action={
              <Link className="action primary" to="/market">
                去集市看看
              </Link>
            }
          />
        ) : (
          <div className="goods-grid">
            {visible.map((p) => (
              <ProductCard
                key={p.id}
                product={toCard(p)}
                favoriteAction={
                  <button
                    type="button"
                    disabled={change.isPending}
                    onClick={() => change.mutate({ id: p.id, title: p.title })}
                    aria-label={'取消收藏 ' + p.title}
                    aria-pressed="true"
                  >
                    <Heart fill="currentColor" size={19} />
                  </button>
                }
              />
            ))}
          </div>
        )}
        {query.hasNextPage && (
          <button
            className="action mt-6 w-full"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchNextPageError ? '加载失败，重试' : '加载更多收藏'}
          </button>
        )}
      </div>
    </AccountLayout>
  );
}
