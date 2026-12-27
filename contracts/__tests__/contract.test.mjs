import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';

import Ajv from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import YAML from 'yaml';

const require = createRequire(import.meta.url);
const root = process.cwd();
const spec = YAML.parse(readFileSync(path.join(root, 'contracts/openapi.yaml'), 'utf8'));
const shared = require('../../packages/shared/dist/index.js');

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

// OpenAPI 3.0 component schemas use draft-07 semantics for exclusiveMinimum.
const ajvOpenApi = new Ajv({ allErrors: true, strict: false });
addFormats(ajvOpenApi);

function resolveRef(schema, doc) {
  if (!schema || typeof schema !== 'object') return schema;
  if (schema.$ref) {
    const parts = schema.$ref.replace(/^#\//, '').split('/');
    let current = doc;
    for (const part of parts) {
      current = current?.[part];
    }
    return resolveRef(current, doc);
  }
  if (Array.isArray(schema)) {
    return schema.map((item) => resolveRef(item, doc));
  }
  const clone = {};
  for (const [key, value] of Object.entries(schema)) {
    clone[key] = resolveRef(value, doc);
  }
  return clone;
}

test('OpenAPI spec exposes the full REST contract surface and response schemas', () => {
  assert.equal(spec.openapi, '3.0.3');

  for (const pathName of [
    '/auth/register',
    '/auth/login',
    '/auth/refresh',
    '/auth/logout',
    '/auth/me',
    '/auth/reset-password',
    '/products',
    '/products/latest',
    '/products/my',
    '/products/suggestions',
    '/products/{id}',
    '/products/{id}/status',
    '/products/{id}/view',
    '/orders',
    '/orders/me',
    '/orders/my/purchases',
    '/orders/my/sales',
    '/orders/{id}',
    '/orders/{id}/ship',
    '/orders/{id}/complete',
    '/orders/{id}/cancel',
    '/orders/{id}/chat',
    '/orders/{id}/reports',
    '/categories',
    '/users/me',
    '/users/me/products',
    '/users/{userId}',
    '/users/{userId}/products',
    '/chat/start',
    '/chat/sessions',
    '/chat/sessions/{sessionId}/messages',
    '/chat/sessions/{sessionId}',
    '/chat/sessions/{sessionId}/read',
    '/chat/messages',
    '/chat/messages/{messageId}/recall',
    '/chat/ws-ticket',
    '/favorites',
    '/favorites/check/{productId}',
    '/favorites/{productId}',
    '/upload/avatar',
    '/upload/product',
    '/upload/products',
    '/upload/chat',
    '/upload/presign',
    '/upload/complete',
    '/admin/statistics',
    '/admin/users',
    '/admin/users/{userId}/toggle-status',
    '/admin/products',
    '/admin/products/{productId}',
    '/admin/orders',
    '/admin/order-reports',
    '/admin/categories',
    '/admin/categories/{categoryId}',
  ]) {
    assert.ok(spec.paths[pathName], `missing path ${pathName}`);
  }

  for (const schemaName of [
    'RegisterRequest',
    'LoginRequest',
    'ResetPasswordRequest',
    'CreateProductRequest',
    'UpdateProductStatusRequest',
    'CreateOrderRequest',
    'UpdateProfileRequest',
    'StartChatRequest',
    'WsTicketRequest',
    'SendMessageRequest',
    'CompleteUploadRequest',
    'CreateCategoryRequest',
    'ApiResponse',
    'ErrorResponse',
    'User',
    'UserProfile',
    'AuthData',
    'Product',
    'ProductPage',
    'ProductFacets',
    'SearchSuggestion',
    'Order',
    'OrderDetail',
    'ChatSession',
    'ChatMessage',
    'WsTicketData',
    'FavoriteItem',
    'UploadResult',
    'PresignUploadResult',
    'AdminStatistics',
    'AdminUserList',
    'AdminProductList',
    'AdminOrderList',
    'OrderReport',
    'OrderReportList',
    'OrderReportEnvelope',
    'OrderReportListEnvelope',
    'AdminCategoryItem',
  ]) {
    assert.ok(spec.components.schemas[schemaName], `missing schema ${schemaName}`);
  }
});

const payloadExamples = [
  {
    schema: 'RegisterRequest',
    zod: 'registerSchema',
    value: { studentId: '20240001', password: 'secret123', phone: '13800138000', name: 'Ada' },
  },
  {
    schema: 'LoginRequest',
    zod: 'loginSchema',
    value: { studentId: '20240001', password: 'secret123' },
  },
  {
    schema: 'ResetPasswordRequest',
    zod: 'resetPasswordSchema',
    value: { oldPassword: 'secret123', newPassword: 'newsecret123' },
  },
  {
    schema: 'CreateProductRequest',
    zod: 'createProductSchema',
    value: {
      title: 'Bicycle',
      description: 'Almost new city bicycle',
      price: 320,
      location: 'North gate',
      images: ['products/a.jpg'],
    },
  },
  {
    schema: 'UpdateProductStatusRequest',
    zod: 'updateProductStatusSchema',
    value: { status: 'SOLD' },
  },
  {
    schema: 'UpdateProductStatusRequest',
    zod: 'updateProductStatusSchema',
    value: { status: 'ON_SALE' },
  },
  {
    schema: 'CreateOrderRequest',
    zod: 'createOrderSchema',
    value: {
      productId: 12,
      meetLocation: 'Library entrance',
      contactPhone: '13900000000',
      contactName: 'Ada',
    },
  },
  {
    schema: 'UpdateProfileRequest',
    zod: 'updateProfileSchema',
    value: { name: 'Ada', campus: 'Main campus', bio: 'Hello' },
  },
  {
    schema: 'StartChatRequest',
    zod: 'startChatSchema',
    value: { productId: 12 },
  },
  {
    schema: 'WsTicketRequest',
    zod: 'wsTicketSchema',
    value: { sessionId: 3 },
  },
  {
    schema: 'SendMessageRequest',
    zod: 'sendMessageSchema',
    value: { sessionId: 3, content: 'Is it still available?' },
  },
];

for (const example of payloadExamples) {
  test(`example for ${example.schema} satisfies both Zod and OpenAPI`, () => {
    assert.ok(shared[example.zod], `missing Zod schema ${example.zod} in @unimart/shared`);
    assert.equal(
      shared[example.zod].safeParse(example.value).success,
      true,
      `Zod rejected example for ${example.schema}`,
    );

    const validate = ajvOpenApi.compile(spec.components.schemas[example.schema]);
    assert.equal(validate(example.value), true, ajvOpenApi.errorsText(validate.errors));
  });
}

test('product status contract rejects manual reserved and deleted transitions', () => {
  assert.equal(shared.updateProductStatusSchema.safeParse({ status: 'RESERVED' }).success, false);
  assert.equal(shared.updateProductStatusSchema.safeParse({ status: 'DELETED' }).success, false);

  const validate = ajvOpenApi.compile(spec.components.schemas.UpdateProductStatusRequest);
  assert.equal(validate({ status: 'RESERVED' }), false);
  assert.equal(validate({ status: 'DELETED' }), false);
  assert.equal(validate({ status: 'ON_SALE' }), true);
  assert.equal(validate({ status: 'SOLD' }), true);
});

const responseExamples = [
  {
    schema: 'ProductPageEnvelope',
    value: {
      success: true,
      data: {
        content: [
          {
            id: 1,
            sellerId: 2,
            title: 'Desk lamp',
            description: 'Warm light',
            price: 35,
            status: 'ON_SALE',
            viewCount: 10,
            createdAt: '2026-12-21T10:00:00Z',
            updatedAt: '2026-12-21T10:00:00Z',
            images: [{ id: 1, productId: 1, url: '/uploads/products/a.jpg' }],
            seller: {
              id: 2,
              studentId: '20240002',
              createdAt: '2026-12-21T09:00:00Z',
              updatedAt: '2026-12-21T09:00:00Z',
            },
          },
        ],
        totalElements: 1,
        totalPages: 1,
        size: 20,
        number: 0,
        facets: { categoryId: { 1: 1 }, location: { 北门: 1 } },
      },
    },
  },
  {
    schema: 'PresignUploadEnvelope',
    value: {
      success: true,
      data: {
        uploadUrl: 'http://localhost/minio/unimart-uploads/products/a.jpg?X-Amz-Signature=demo',
        url: '/uploads/products/a.jpg',
        key: 'products/a.jpg',
        filename: 'a.jpg',
        method: 'PUT',
        expiresIn: 900,
      },
    },
  },
  {
    schema: 'AdminStatisticsEnvelope',
    value: {
      success: true,
      data: {
        totalUsers: 10,
        totalProducts: 5,
        totalOrders: 3,
        activeUsers: 8,
        todayUsers: 1,
        todayProducts: 1,
        todayOrders: 1,
        orderStatusDistribution: [{ status: 'PENDING', count: 2 }],
        salesTrend: [{ date: '2026-12-21', amount: 120 }],
        userGrowthTrend: [{ month: '2026-12', users: 10, newUsers: 3 }],
      },
    },
  },
  {
    schema: 'AdminUserListEnvelope',
    value: {
      success: true,
      data: {
        users: [
          {
            id: 1,
            studentId: '20240001',
            phone: '13800138000',
            role: 'USER',
            enabled: true,
            createdAt: '2026-12-21T09:00:00Z',
            updatedAt: '2026-12-21T09:00:00Z',
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      },
    },
  },
  {
    schema: 'ChatSessionListEnvelope',
    value: {
      success: true,
      data: [
        {
          id: 5,
          productId: 1,
          buyerId: 2,
          sellerId: 3,
          partnerId: 3,
          partnerName: 'Seller A',
          partnerAvatar: '/uploads/avatars/s.png',
          productTitle: 'Desk lamp',
          productThumbnail: '/uploads/products/a.jpg',
          productPrice: 35,
          unreadCount: 1,
          lastTime: '2026-12-21T10:05:00Z',
          lastMessage: {
            id: 9,
            sessionId: 5,
            senderId: 3,
            content: 'Still available',
            type: 'TEXT',
            isRecalled: false,
            isRead: false,
            createdAt: '2026-12-21T10:05:00Z',
          },
          createdAt: '2026-12-21T10:00:00Z',
          updatedAt: '2026-12-21T10:05:00Z',
        },
      ],
    },
  },
  {
    schema: 'WsTicketEnvelope',
    value: {
      success: true,
      data: {
        ticket: '0123456789abcdef0123456789abcdef',
        expiresIn: 30,
      },
    },
  },
  {
    schema: 'OrderListEnvelope',
    value: {
      success: true,
      data: [
        {
          id: 11,
          orderNo: 'ORD-20261221-001',
          productId: 1,
          buyerId: 2,
          sellerId: 3,
          priceSnapshot: 35,
          status: 'PENDING',
          productTitle: 'Desk lamp',
          buyerName: 'Buyer B',
          sellerName: 'Seller A',
          buyer: {
            id: 2,
            studentId: '20240002',
            createdAt: '2026-12-21T09:00:00Z',
            updatedAt: '2026-12-21T09:00:00Z',
          },
          seller: {
            id: 3,
            studentId: '20240003',
            createdAt: '2026-12-21T09:00:00Z',
            updatedAt: '2026-12-21T09:00:00Z',
          },
          createdAt: '2026-12-21T10:00:00Z',
          updatedAt: '2026-12-21T10:00:00Z',
        },
      ],
    },
  },
  {
    schema: 'OrderDetailEnvelope',
    value: {
      success: true,
      data: {
        id: 11,
        orderNo: 'ORD-20261221-001',
        productId: 1,
        buyerId: 2,
        sellerId: 3,
        priceSnapshot: 35,
        status: 'PENDING',
        meetLocation: 'Library entrance',
        contactName: 'Buyer B',
        contactPhone: '13900000000',
        remark: 'Please call before arrival',
        createdAt: '2026-12-21T10:00:00Z',
        updatedAt: '2026-12-21T10:00:00Z',
        buyer: {
          id: 2,
          studentId: '20240002',
          createdAt: '2026-12-21T09:00:00Z',
          updatedAt: '2026-12-21T09:00:00Z',
        },
        seller: {
          id: 3,
          studentId: '20240003',
          createdAt: '2026-12-21T09:00:00Z',
          updatedAt: '2026-12-21T09:00:00Z',
        },
      },
    },
  },
  {
    schema: 'OrderReportListEnvelope',
    value: {
      success: true,
      data: {
        reports: [
          {
            id: 3,
            orderId: 11,
            orderNo: 'ORD-20261221-001',
            reporterId: 2,
            reason: '商品与描述不符',
            createdAt: '2026-12-21T10:10:00Z',
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      },
    },
  },
];

for (const example of responseExamples) {
  test(`response example for ${example.schema} satisfies OpenAPI`, () => {
    const resolved = resolveRef(spec.components.schemas[example.schema], spec);
    const validate = ajvOpenApi.compile(resolved);
    assert.equal(validate(example.value), true, ajvOpenApi.errorsText(validate.errors));
  });
}

test('Redis Stream event schema validates versioned jobs, optional traceparent, and rejects bad payloads', () => {
  const schema = JSON.parse(
    readFileSync(path.join(root, 'contracts/events/image-optimize.v1.schema.json'), 'utf8'),
  );
  const validate = ajv.compile(schema);
  const [validEvent] = schema.examples;

  assert.equal(validate(validEvent), true, ajv.errorsText(validate.errors));
  assert.equal(
    validate({
      ...validEvent,
      traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
    }),
    true,
    ajv.errorsText(validate.errors),
  );
  assert.equal(validate({ ...validEvent, version: 2 }), false);
  assert.equal(validate({ ...validEvent, path: '../secret.jpg' }), false);
  assert.equal(validate({ ...validEvent, kind: 'unknown' }), false);
  assert.equal(validate({ ...validEvent, traceparent: 'not-a-traceparent' }), false);
});

test('generated TS event validator enforces cross-field invariants', () => {
  const validEvent = {
    version: 1,
    path: 'products/1700000000-abc.jpg',
    kind: 'products',
    filename: '1700000000-abc.jpg',
  };

  assert.equal(shared.validateImageOptimizeEvent(validEvent), true);
  assert.equal(shared.validateImageOptimizeEvent({ ...validEvent, filename: 'other.jpg' }), false);
  assert.equal(shared.validateImageOptimizeEvent({ ...validEvent, version: 2 }), false);
});

test('generated TypeScript and Go event types follow the JSON Schema', () => {
  const schema = JSON.parse(
    readFileSync(path.join(root, 'contracts/events/image-optimize.v1.schema.json'), 'utf8'),
  );
  const eventTs = readFileSync(path.join(root, 'packages/shared/src/generated/events.ts'), 'utf8');
  const eventGo = readFileSync(path.join(root, 'worker/internal/contract/events_gen.go'), 'utf8');

  assert.match(eventTs, /export interface ImageOptimizeEventV1/);
  assert.match(eventTs, /version: 1;/);
  assert.match(eventTs, /kind: "avatars" \| "products" \| "chat";/);
  assert.match(eventTs, /traceparent\?: string;/);

  assert.match(eventGo, /type ImageOptimizeEventV1 struct/);
  assert.match(eventGo, /func \(e ImageOptimizeEventV1\) Validate\(\) error/);
  for (const property of Object.keys(schema.properties)) {
    assert.match(eventGo, new RegExp(`json:"${property}(,omitempty)?"`));
  }
});
