import { ProductStatus } from './constants';
import type { MessageType, OrderStatus } from './constants';
import type { ApiComponents } from './generated';

export * from './constants';
export * from './generated';

/**
 * Request payloads and core API DTOs are derived from the generated OpenAPI
 * types so the contract stays the single source of truth;
 * `npm run check:contracts` catches drift.
 */
type ApiSchemas = ApiComponents['schemas'];

export interface UserProfile extends Omit<
  ApiSchemas['UserProfile'],
  'name' | 'studentId' | 'phone' | 'campus' | 'avatarUrl' | 'major' | 'grade' | 'bio'
> {
  name?: string;
  studentId?: string;
  phone?: string | null;
  campus?: string;
  avatarUrl?: string;
  major?: string;
  grade?: string;
  bio?: string;
}

export interface User extends Omit<ApiSchemas['User'], 'createdAt' | 'updatedAt' | 'profile'> {
  createdAt: Date | string;
  updatedAt: Date | string;
  profile?: UserProfile;
}

export type LoginRequest = ApiSchemas['LoginRequest'];

export type RegisterRequest = ApiSchemas['RegisterRequest'];

export interface AuthTokenPayload {
  id: number;
  studentId: string;
  phone?: string | null;
  role: string;
  /** JWT ID，用于登出时按令牌粒度加入黑名单 */
  jti?: string;
  exp?: number;
  iat?: number;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export type AccessTokenResponse = ApiSchemas['AccessTokenData'];

export type UpdateProfileRequest = ApiSchemas['UpdateProfileRequest'];

export type ResetPasswordRequest = ApiSchemas['ResetPasswordRequest'];

export type Category = ApiSchemas['Category'];

export type ProductImage = ApiSchemas['ProductImage'];

export type ProductFacets = ApiSchemas['ProductFacets'];

export type SearchSuggestion = ApiSchemas['SearchSuggestion'];

export interface Product extends Omit<
  ApiSchemas['Product'],
  'images' | 'seller' | 'category' | 'categoryId' | 'status' | 'createdAt' | 'updatedAt'
> {
  categoryId?: number;
  status: ProductStatus | string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface ProductWithDetails extends Product {
  images: ProductImage[];
  seller: User;
  category?: Category;
}

export interface ProductListItem extends Product {
  images: ProductImage[];
  seller: User;
}

export type CreateProductRequest = ApiSchemas['CreateProductRequest'];

export type UpdateProductRequest = ApiSchemas['UpdateProductRequest'];

export interface UpdateProductStatusRequest {
  status: typeof ProductStatus.ON_SALE | typeof ProductStatus.SOLD;
}

export interface Order extends Omit<
  ApiSchemas['Order'],
  'status' | 'createdAt' | 'updatedAt' | 'meetTime'
> {
  status: OrderStatus | string;
  meetTime?: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface OrderWithDetails extends Order {
  product?: ProductWithDetails;
  buyer: User;
  seller: User;
  contactName?: string | null;
  contactPhone?: string | null;
  productTitle?: string;
  productImage?: string;
  productPrice?: number;
  buyerName?: string;
  buyerAvatar?: string;
  sellerName?: string;
  sellerAvatar?: string;
}

export type CreateOrderRequest = ApiSchemas['CreateOrderRequest'];

export interface OrderReport extends Omit<ApiSchemas['OrderReport'], 'createdAt'> {
  createdAt: Date | string;
}

export interface OrderReportList {
  reports: OrderReport[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ChatSession extends Omit<
  ApiSchemas['ChatSession'],
  | 'createdAt'
  | 'updatedAt'
  | 'product'
  | 'buyer'
  | 'seller'
  | 'lastMessage'
  | 'lastTime'
  | 'partnerAvatar'
> {
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface ChatMessage extends Omit<
  ApiSchemas['ChatMessage'],
  'type' | 'isRead' | 'createdAt' | 'recalledAt'
> {
  type: MessageType;
  isRead?: boolean;
  createdAt: Date | string;
  recalledAt?: Date | string;
}

export interface ChatSessionWithDetails extends ChatSession {
  product: Product;
  buyer: User;
  seller: User;
  lastMessage?: ChatMessage;
  partnerId?: number;
  partnerName?: string;
  partnerAvatar?: string | null;
  productThumbnail?: string;
  productTitle?: string;
  productPrice?: number;
  lastTime?: Date | string;
  unreadCount?: number;
}

export interface ChatMessageWithSender extends ChatMessage {
  sender: User;
}

export type SendMessageRequest = ApiSchemas['SendMessageRequest'];

export type StartChatRequest = ApiSchemas['StartChatRequest'];

export type WsTicketRequest = ApiSchemas['WsTicketRequest'];

export type WsTicketResponse = ApiSchemas['WsTicketData'];

export interface Favorite {
  id: number;
  userId: number;
  productId: number;
  createdAt: Date | string;
}

export interface FavoriteWithProduct extends Favorite {
  product: ProductWithDetails;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data: T;
  message?: string;
}

export interface PageResponse<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
  facets?: ProductFacets;
}

export type UploadResponse = ApiSchemas['UploadResult'];

export type PresignUploadResponse = ApiSchemas['PresignUploadResult'];

export type CompleteUploadRequest = ApiSchemas['CompleteUploadRequest'];

export type AdminOrderStatusDistributionItem = ApiSchemas['AdminOrderStatusDistributionItem'];

export type AdminSalesTrendPoint = ApiSchemas['AdminSalesTrendPoint'];

export type AdminUserGrowthTrendPoint = ApiSchemas['AdminUserGrowthTrendPoint'];

export type AdminStatistics = ApiSchemas['AdminStatistics'];

export interface AdminUserListItem extends Omit<
  ApiSchemas['AdminUserItem'],
  'createdAt' | 'updatedAt'
> {
  createdAt: Date | string;
  updatedAt: Date | string;
}

export type AdminUserStatusUpdate = ApiSchemas['AdminUserStatusUpdate'];

export interface AdminUserListResponse extends Omit<ApiSchemas['AdminUserList'], 'users'> {
  users: AdminUserListItem[];
}

export interface AdminProductListItem extends Omit<
  ApiSchemas['AdminProductItem'],
  'status' | 'createdAt' | 'categoryId'
> {
  status: ProductStatus | string;
  categoryId?: number | null;
  createdAt: Date | string;
}

export interface AdminProductListResponse extends Omit<ApiSchemas['AdminProductList'], 'products'> {
  products: AdminProductListItem[];
}

export type AdminOrderListItem = Order;

export interface AdminOrderListResponse extends Omit<ApiSchemas['AdminOrderList'], 'orders'> {
  orders: AdminOrderListItem[];
}

export type AdminCategoryListItem = ApiSchemas['AdminCategoryItem'];

export * from './schemas';
