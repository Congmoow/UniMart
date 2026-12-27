import axios from 'axios';
import request from './axios';
import type {
  AdminCategoryListItem,
  AdminOrderListResponse,
  AdminProductListResponse,
  AdminStatistics,
  AdminUserListResponse,
  AdminUserStatusUpdate,
  ApiResponse,
  AuthResponse,
  Category,
  ChatMessageWithSender,
  ChatSessionWithDetails,
  CreateOrderRequest,
  CreateProductRequest,
  FavoriteWithProduct,
  LoginRequest,
  Order,
  OrderWithDetails,
  PageResponse,
  PresignUploadResponse,
  Product,
  ProductListItem,
  ProductWithDetails,
  RegisterRequest,
  ResetPasswordRequest,
  SearchSuggestion,
  SendMessageRequest,
  UpdateProductRequest,
  UpdateProfileRequest,
  UploadResponse,
  User,
  WsTicketResponse,
} from '@unimart/shared';

function uploadKindForType(type: 'avatar' | 'product' | 'chat'): 'avatars' | 'products' | 'chat' {
  if (type === 'avatar') return 'avatars';
  if (type === 'product') return 'products';
  return 'chat';
}

function uploadMultipartFallback(
  file: File,
  type: 'avatar' | 'product' | 'chat',
): Promise<ApiResponse<UploadResponse>> {
  const formData = new FormData();
  const fieldName = type === 'avatar' ? 'avatar' : 'image';
  formData.append(fieldName, file);

  return request.post(`/upload/${type}`, formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
}

export const authApi = {
  login: (data: LoginRequest): Promise<ApiResponse<AuthResponse>> =>
    request.post('/auth/login', data),

  register: (data: RegisterRequest): Promise<ApiResponse<AuthResponse>> =>
    request.post('/auth/register', data),

  me: (): Promise<ApiResponse<User>> => request.get('/auth/me'),

  resetPassword: (data: ResetPasswordRequest): Promise<ApiResponse<void>> =>
    request.post('/auth/reset-password', data),
};

export const productApi = {
  getLatest: (): Promise<ApiResponse<ProductListItem[]>> => request.get('/products/latest'),

  getSuggestions: (q: string, limit = 8): Promise<ApiResponse<SearchSuggestion[]>> =>
    request.get('/products/suggestions', { params: { q, limit } }),

  getList: (params: {
    categoryId?: number;
    keyword?: string;
    location?: string;
    minPrice?: number;
    maxPrice?: number;
    sort?: string;
    page?: number;
    size?: number;
  }): Promise<ApiResponse<PageResponse<ProductListItem>>> => request.get('/products', { params }),

  getDetail: (id: number): Promise<ApiResponse<ProductWithDetails>> =>
    request.get(`/products/${id}`),

  increaseView: (id: number): Promise<ApiResponse<void>> => request.post(`/products/${id}/view`),

  create: (data: CreateProductRequest): Promise<ApiResponse<{ id: number }>> =>
    request.post('/products', data),

  update: (id: number, data: UpdateProductRequest): Promise<ApiResponse<void>> =>
    request.put(`/products/${id}`, data),

  delete: (id: number): Promise<ApiResponse<void>> => request.delete(`/products/${id}`),

  getCategories: (): Promise<ApiResponse<Category[]>> => request.get('/categories'),

  updateStatus: (id: number, status: string): Promise<ApiResponse<Product>> =>
    request.patch(`/products/${id}/status`, { status }),
};

export const userApi = {
  getProfile: (id: number): Promise<ApiResponse<User>> => request.get(`/users/${id}`),

  getMyProducts: (
    status?: string,
    pagination: { limit?: number; offset?: number } = {},
  ): Promise<ApiResponse<ProductListItem[]>> =>
    request.get('/users/me/products', { params: { status, ...pagination } }),

  getUserProducts: (
    id: number,
    status?: string,
    pagination: { limit?: number; offset?: number } = {},
  ): Promise<ApiResponse<ProductListItem[]>> =>
    request.get(`/users/${id}/products`, { params: { status, ...pagination } }),

  updateProfile: (data: UpdateProfileRequest): Promise<ApiResponse<User>> =>
    request.put('/users/me', data),
};

export const orderApi = {
  create: (data: CreateOrderRequest): Promise<ApiResponse<OrderWithDetails>> =>
    request.post('/orders', data),

  getDetail: (id: number): Promise<ApiResponse<OrderWithDetails>> => request.get(`/orders/${id}`),

  getMyOrders: (
    role?: string,
    status?: string,
    pagination: { limit?: number; offset?: number } = {},
  ): Promise<ApiResponse<OrderWithDetails[]>> =>
    request.get('/orders/me', { params: { role, status, ...pagination } }),

  ship: (id: number): Promise<ApiResponse<Order>> => request.post(`/orders/${id}/ship`),

  complete: (id: number): Promise<ApiResponse<Order>> => request.post(`/orders/${id}/complete`),

  cancel: (id: number): Promise<ApiResponse<Order>> => request.post(`/orders/${id}/cancel`),
};

export const chatApi = {
  getList: (
    pagination: { limit?: number; offset?: number } = {},
  ): Promise<ApiResponse<ChatSessionWithDetails[]>> =>
    Object.keys(pagination).length > 0
      ? request.get('/chat/sessions', { params: pagination })
      : request.get('/chat/sessions'),

  getMessages: (
    sessionId: number,
    pagination: { limit?: number; beforeId?: number } = {},
  ): Promise<ApiResponse<ChatMessageWithSender[]>> =>
    Object.keys(pagination).length > 0
      ? request.get(`/chat/sessions/${sessionId}/messages`, { params: pagination })
      : request.get(`/chat/sessions/${sessionId}/messages`),

  sendMessage: (
    sessionId: number,
    data: Omit<SendMessageRequest, 'sessionId'>,
  ): Promise<ApiResponse<ChatMessageWithSender>> =>
    request.post('/chat/messages', { ...data, sessionId }),

  startChat: (productId: number): Promise<ApiResponse<ChatSessionWithDetails>> =>
    request.post('/chat/start', { productId }),

  markAsRead: (sessionId: number): Promise<ApiResponse<void>> =>
    request.post(`/chat/sessions/${sessionId}/read`),

  recallMessage: (messageId: number): Promise<ApiResponse<ChatMessageWithSender | null>> =>
    request.post(`/chat/messages/${messageId}/recall`),

  issueWsTicket: (sessionId: number): Promise<ApiResponse<WsTicketResponse>> =>
    request.post('/chat/ws-ticket', { sessionId }),
};

export const fileApi = {
  presignUpload: (
    kind: 'avatars' | 'products' | 'chat',
    filename: string,
  ): Promise<ApiResponse<PresignUploadResponse>> =>
    request.post('/upload/presign', undefined, { params: { kind, filename } }),

  completeUpload: (
    kind: 'avatars' | 'products' | 'chat',
    filename: string,
  ): Promise<ApiResponse<UploadResponse>> => request.post('/upload/complete', { kind, filename }),

  uploadImage: async (
    file: File,
    type: 'avatar' | 'product' | 'chat' = 'product',
  ): Promise<ApiResponse<UploadResponse>> => {
    const kind = uploadKindForType(type);
    try {
      const presign = await fileApi.presignUpload(kind, file.name);
      if (!presign.success || !presign.data?.uploadUrl || !presign.data?.filename) {
        return uploadMultipartFallback(file, type);
      }

      const putResponse = await fetch(presign.data.uploadUrl, {
        method: 'PUT',
        body: file,
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
        },
      });
      if (!putResponse.ok) {
        throw new Error(`Direct upload failed with status ${putResponse.status}`);
      }

      return fileApi.completeUpload(kind, presign.data.filename);
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 503) {
        return uploadMultipartFallback(file, type);
      }
      throw error;
    }
  },
};

export const favoriteApi = {
  listMy: (
    pagination: { limit?: number; offset?: number } = {},
  ): Promise<ApiResponse<FavoriteWithProduct[]>> =>
    Object.keys(pagination).length > 0
      ? request.get('/favorites', { params: pagination })
      : request.get('/favorites'),

  add: (productId: number): Promise<ApiResponse<FavoriteWithProduct>> =>
    request.post(`/favorites/${productId}`),

  remove: (productId: number): Promise<ApiResponse<void>> =>
    request.delete(`/favorites/${productId}`),
};

export const adminApi = {
  getStatistics: (): Promise<ApiResponse<AdminStatistics>> => request.get('/admin/statistics'),

  getAllUsers: (params: {
    page?: number;
    pageSize?: number;
    keyword?: string;
  }): Promise<ApiResponse<AdminUserListResponse>> => request.get('/admin/users', { params }),

  toggleUserStatus: (userId: number): Promise<ApiResponse<AdminUserStatusUpdate>> =>
    request.put(`/admin/users/${userId}/toggle-status`),

  getAllProducts: (params: {
    page?: number;
    pageSize?: number;
    keyword?: string;
  }): Promise<ApiResponse<AdminProductListResponse>> => request.get('/admin/products', { params }),

  deleteProduct: (productId: number): Promise<ApiResponse<void>> =>
    request.delete(`/admin/products/${productId}`),

  getAllOrders: (params: {
    page?: number;
    pageSize?: number;
    keyword?: string;
  }): Promise<ApiResponse<AdminOrderListResponse>> => request.get('/admin/orders', { params }),

  getAllCategories: (): Promise<ApiResponse<AdminCategoryListItem[]>> =>
    request.get('/admin/categories'),

  createCategory: (
    name: string,
  ): Promise<ApiResponse<Pick<AdminCategoryListItem, 'id' | 'name'>>> =>
    request.post('/admin/categories', { name }),

  deleteCategory: (categoryId: number): Promise<ApiResponse<void>> =>
    request.delete(`/admin/categories/${categoryId}`),
};
