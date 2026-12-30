import { QueryClient } from '@tanstack/react-query';

export const queryKeys = {
  products: {
    all: ['products'] as const,
    latest: () => [...queryKeys.products.all, 'latest'] as const,
    categories: () => [...queryKeys.products.all, 'categories'] as const,
    list: (params: Record<string, unknown>) => [...queryKeys.products.all, 'list', params] as const,
    detail: (id: number) => [...queryKeys.products.all, 'detail', id] as const,
  },
  favorites: {
    all: ['favorites'] as const,
    mine: (userId: number) => [...queryKeys.favorites.all, 'mine', userId] as const,
  },
  orders: {
    all: ['orders'] as const,
    mine: (userId: number, role?: string, status?: string) =>
      [...queryKeys.orders.all, 'mine', userId, role ?? 'BUY', status ?? 'ALL'] as const,
    detail: (id: number) => [...queryKeys.orders.all, 'detail', id] as const,
  },
};

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}

export const appQueryClient = createAppQueryClient();

export function clearPrivateQueryCache(): void {
  const isPrivateQuery = (query: { queryKey: readonly unknown[] }) => {
    const root = query.queryKey[0];
    return root === 'favorites' || root === 'orders' || root === 'admin';
  };
  void appQueryClient.cancelQueries({ predicate: isPrivateQuery });
  appQueryClient.removeQueries({ predicate: isPrivateQuery });
}
