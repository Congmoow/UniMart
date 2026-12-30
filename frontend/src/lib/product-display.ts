import type { ProductListItem } from '@unimart/shared';
import { getDisplayAvatar, getUserDisplayName } from './user-display';
import { PRODUCT_IMAGE_FALLBACK } from './image-fallback';

export function relativeTime(value?: string | Date | null) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return minutes + '分钟前';
  if (minutes < 1440) return Math.floor(minutes / 60) + '小时前';
  if (minutes < 10080) return Math.floor(minutes / 1440) + '天前';
  return date.toLocaleDateString('zh-CN');
}
export function toCard(product: ProductListItem) {
  return {
    id: product.id,
    title: product.title,
    price: product.price,
    originalPrice: product.originalPrice,
    status: product.status,
    description: product.description || '',
    location: product.location || '校内',
    image: product.images?.[0]?.url || PRODUCT_IMAGE_FALLBACK,
    timeAgo: relativeTime(product.createdAt),
    seller: {
      name: getUserDisplayName(product.seller),
      avatar: getDisplayAvatar(product.seller, product.sellerId),
    },
  };
}

export const campuses = ['下沙校区', '南浔校区'] as const;
export const productState = (status: string) =>
  status === 'RESERVED'
    ? '已预订'
    : status === 'SOLD'
      ? '已售出'
      : status === 'ON_SALE'
        ? '在售'
        : '已下架';
