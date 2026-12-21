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

test('OpenAPI spec exposes the core REST contract surface', () => {
  assert.equal(spec.openapi, '3.0.3');

  for (const pathName of [
    '/auth/register',
    '/auth/login',
    '/auth/refresh',
    '/auth/logout',
    '/auth/me',
    '/auth/reset-password',
    '/products',
    '/products/{id}',
    '/orders',
    '/categories',
    '/users/me',
    '/chat/messages',
    '/favorites',
    '/upload/avatar',
    '/admin/statistics',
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
    'SendMessageRequest',
    'ApiResponse',
    'ErrorResponse',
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
    schema: 'SendMessageRequest',
    zod: 'sendMessageSchema',
    value: { sessionId: 3, content: 'Is it still available?' },
  },
];

for (const example of payloadExamples) {
  test(`example for ${example.schema} satisfies both Zod and OpenAPI`, () => {
    if (shared[example.zod]) {
      assert.equal(
        shared[example.zod].safeParse(example.value).success,
        true,
        `Zod rejected example for ${example.schema}`,
      );
    }

    const validate = ajvOpenApi.compile(spec.components.schemas[example.schema]);
    assert.equal(validate(example.value), true, ajvOpenApi.errorsText(validate.errors));
  });
}

test('Redis Stream event schema validates versioned jobs and rejects bad payloads', () => {
  const schema = JSON.parse(
    readFileSync(path.join(root, 'contracts/events/image-optimize.v1.schema.json'), 'utf8'),
  );
  const validate = ajv.compile(schema);
  const [validEvent] = schema.examples;

  assert.equal(validate(validEvent), true, ajv.errorsText(validate.errors));
  assert.equal(validate({ ...validEvent, version: 2 }), false);
  assert.equal(validate({ ...validEvent, path: '../secret.jpg' }), false);
  assert.equal(validate({ ...validEvent, kind: 'unknown' }), false);
});

test('generated TS event validator enforces cross-field invariants', () => {
  const validEvent = {
    version: 1,
    path: 'products/1700000000-abc.jpg',
    kind: 'products',
    filename: '1700000000-abc.jpg',
  };

  assert.equal(shared.validateImageOptimizeEvent(validEvent), true);
  assert.equal(
    shared.validateImageOptimizeEvent({ ...validEvent, filename: 'other.jpg' }),
    false,
  );
  assert.equal(
    shared.validateImageOptimizeEvent({ ...validEvent, version: 2 }),
    false,
  );
});

test('generated TypeScript and Go event types follow the JSON Schema', () => {
  const schema = JSON.parse(
    readFileSync(path.join(root, 'contracts/events/image-optimize.v1.schema.json'), 'utf8'),
  );
  const eventTs = readFileSync(
    path.join(root, 'packages/shared/src/generated/events.ts'),
    'utf8',
  );
  const eventGo = readFileSync(
    path.join(root, 'worker/internal/contract/events_gen.go'),
    'utf8',
  );

  assert.match(eventTs, /export interface ImageOptimizeEventV1/);
  assert.match(eventTs, /version: 1;/);
  assert.match(eventTs, /kind: "avatars" \| "products" \| "chat";/);

  assert.match(eventGo, /type ImageOptimizeEventV1 struct/);
  assert.match(eventGo, /func \(e ImageOptimizeEventV1\) Validate\(\) error/);
  for (const property of Object.keys(schema.properties)) {
    assert.match(eventGo, new RegExp(`json:"${property}"`));
  }
});
