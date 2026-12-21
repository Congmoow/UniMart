type ValueOf<T> = T[keyof T];

export const ProductStatus = {
  ON_SALE: 'ON_SALE',
  RESERVED: 'RESERVED',
  SOLD: 'SOLD',
  DELETED: 'DELETED',
} as const;

export type ProductStatus = ValueOf<typeof ProductStatus>;

export const OrderStatus = {
  PENDING: 'PENDING',
  SHIPPED: 'SHIPPED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;

export type OrderStatus = ValueOf<typeof OrderStatus>;

export const MessageType = {
  TEXT: 'TEXT',
  IMAGE: 'IMAGE',
  SYSTEM: 'SYSTEM',
} as const;

export type MessageType = ValueOf<typeof MessageType>;
