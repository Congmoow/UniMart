import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import type { ApiResponse } from '@unimart/shared';
import { Modal, Notice } from '../Surface';
import type { useToast } from '../../hooks/useToast';
import { queryKeys } from '../../lib/queryClient';

export type AdminToast = ReturnType<typeof useToast>;
export const colors = ['#255ad9', '#26a18a', '#e88943', '#8b79d3', '#e25c78', '#4b98c3', '#65748c'];
export const formatCurrency = (value: number) =>
  '¥' + value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
export const date = (value: string | Date) => new Date(value).toLocaleDateString('zh-CN');
export const time = (value: string | Date) =>
  new Date(value).toLocaleString('zh-CN', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
function message(error: unknown) {
  const response = (error as { response?: { data?: { message?: string } } })?.response;
  return (
    response?.data?.message || (error instanceof Error && error.message) || '请求失败，请稍后重试'
  );
}

export async function unwrap<T>(request: Promise<ApiResponse<T>>) {
  const res = await request;
  if (!res.success) throw new Error(res.message || '请求未成功，请稍后重试');
  return res.data;
}

// 管理数据按标签、检索词和页码隔离，离开当前视图即不再保留。
export function useAdminQuery<T>(
  key: readonly unknown[],
  fetchData: () => Promise<ApiResponse<T>>,
) {
  return useQuery({
    queryKey: ['admin', ...key],
    queryFn: () => unwrap(fetchData()),
    retry: false,
    gcTime: 0,
    staleTime: 0,
  });
}

const pageSize = 20;
export function useAdminPage<T extends { total: number }>(
  key: string,
  keyword: string,
  fetchData: (params: {
    keyword: string;
    page: number;
    pageSize: number;
  }) => Promise<ApiResponse<T>>,
) {
  const [page, setPage] = useState(1);
  const query = useAdminQuery([key, keyword, page], () => fetchData({ page, pageSize, keyword }));
  const last = Math.ceil((query.data?.total ?? 0) / pageSize);
  const pagination =
    last > 1 || page > 1 ? (
      <div className="admin-pagination">
        <span>
          第 {page} / {Math.max(last, page)} 页
        </span>
        <button className="action small" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          <ChevronLeft size={15} />
          上一页
        </button>
        <button className="action small" disabled={page >= last} onClick={() => setPage(page + 1)}>
          下一页
          <ChevronRight size={15} />
        </button>
      </div>
    ) : null;
  return { query, pagination, previous: () => setPage((p) => Math.max(1, p - 1)) };
}

export function AdminBlock<T>({
  title,
  query,
  children,
  action,
  empty = false,
  emptyTitle = '暂无记录',
}: {
  title: ReactNode;
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
  action?: ReactNode;
  empty?: boolean;
  emptyTitle?: string;
}) {
  return (
    <section className="paper admin-block">
      <header>
        <h3>{title}</h3>
        <div>
          {action}
          <button
            className="round-action"
            aria-label="刷新数据"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw size={15} className={query.isFetching ? 'animate-spin' : ''} />
          </button>
        </div>
      </header>
      {query.isError ? (
        <Notice title="数据加载失败" retry={() => void query.refetch()}>
          {message(query.error)}
        </Notice>
      ) : query.isPending ? (
        <Notice busy title="正在加载数据" />
      ) : empty ? (
        <Notice title={emptyTitle} />
      ) : (
        children(query.data)
      )}
    </section>
  );
}

export function AdminDialog({
  title,
  submitLabel,
  children,
  onSubmit,
  onClose,
  danger = false,
  disabled = false,
}: {
  title: string;
  submitLabel: string;
  children: ReactNode;
  onSubmit: () => Promise<void>;
  onClose: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const client = useQueryClient();
  async function submit() {
    if (busy || disabled) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit();
      void client.invalidateQueries({ queryKey: ['admin'] });
      void client.invalidateQueries({ queryKey: queryKeys.products.all });
      onClose();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }
  return (
    <Modal
      title={title}
      locked={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="action" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="submit"
            form="admin-action"
            className={'action ' + (danger ? 'destructive' : 'primary')}
            disabled={busy || disabled}
          >
            {busy ? '提交中…' : submitLabel}
          </button>
        </>
      }
    >
      <form
        id="admin-action"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="admin-prompt"
      >
        {children}
        {error && <p role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
