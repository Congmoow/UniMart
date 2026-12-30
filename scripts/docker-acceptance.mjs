import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { createAcceptanceReporter } from './acceptance-report.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const frontendBaseUrl = process.env.DOCKER_ACCEPTANCE_FRONTEND_URL || 'http://localhost';
const backendBaseUrl = process.env.DOCKER_ACCEPTANCE_BACKEND_URL || 'http://localhost';

const reporter = createAcceptanceReporter({
  repoRoot,
  frontendBaseUrl,
  backendBaseUrl,
  envSnapshot: {
    nodeVersion: process.version,
    nodeEnv: process.env.NODE_ENV ?? null,
    ci: process.env.CI ?? null,
    platform: process.platform,
  },
});

function logStep(message) {
  process.stdout.write(`\n[acceptance] ${message}\n`);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function normalizeCheckPayload(payload) {
  if (
    payload &&
    typeof payload === 'object' &&
    !Array.isArray(payload) &&
    ('value' in payload ||
      'detail' in payload ||
      'businessId' in payload ||
      'businessIds' in payload)
  ) {
    return payload;
  }

  return {
    value: payload,
  };
}

async function runCheck(name, action) {
  try {
    return await reporter.runCheck(name, async () => {
      const payload = normalizeCheckPayload(await action());
      process.stdout.write(`  - ${name}: ${payload.detail ?? 'OK'}\n`);
      return payload;
    });
  } catch (error) {
    process.stdout.write(
      `  - ${name}: FAILED ${error instanceof Error ? error.message : String(error)}\n`,
    );
    throw error;
  }
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  let json = null;

  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  return { response, text, json };
}

function assertErrorResponse(result, expectedStatus, expectedMessageFragment, context) {
  assert(
    result.response.status === expectedStatus,
    `${context} expected ${expectedStatus}, got ${result.response.status}: ${result.text}`,
  );
  assert(result.json?.success === false, `${context} should return success=false`);
  assert(result.json?.statusCode === expectedStatus, `${context} should return statusCode`);

  if (expectedMessageFragment) {
    assert(
      String(result.json?.message || '').includes(expectedMessageFragment),
      `${context} message should include ${expectedMessageFragment}`,
    );
  }
}

function authHeaders(token, extraHeaders = {}) {
  return {
    Authorization: `Bearer ${token}`,
    ...extraHeaders,
  };
}

function uniqueIdentity(prefix) {
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-7);
  const phoneSecondDigit = `${Math.floor(3 + Math.random() * 7)}`;
  const phoneTail = `${Math.floor(100000000 + Math.random() * 900000000)}`;

  return {
    studentId: `${prefix}${stamp}`,
    phone: `1${phoneSecondDigit}${phoneTail}`,
  };
}

async function registerUser(prefix, name) {
  const identity = uniqueIdentity(prefix);
  const body = {
    studentId: identity.studentId,
    password: 'Passw0rd!',
    phone: identity.phone,
    name,
  };

  const { response, text, json } = await requestJson(`${frontendBaseUrl}/api/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  assert(response.ok, `register failed for ${name}: ${response.status} ${text}`);
  assert(json?.success === true, `register payload invalid for ${name}`);
  assert(json?.data?.token, `register token missing for ${name}`);

  return {
    ...body,
    token: json.data.token,
    user: json.data.user,
  };
}

async function loginUser(studentId, password) {
  const { response, json } = await requestJson(`${frontendBaseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ studentId, password }),
  });

  assert(response.ok, `login failed: ${response.status}`);
  assert(json?.success === true, 'login payload invalid');

  return {
    token: json.data.token,
    user: json.data.user,
    setCookie: response.headers.get('set-cookie') || '',
  };
}

async function uploadProductImage(token) {
  const filePath = path.join(repoRoot, 'frontend', 'public', 'images', 'market-favicon.png');
  const fileBuffer = await readFile(filePath);
  const form = new FormData();
  form.append('image', new File([fileBuffer], 'market-favicon.png', { type: 'image/png' }));

  const { response, json } = await requestJson(`${frontendBaseUrl}/api/upload/product`, {
    method: 'POST',
    headers: authHeaders(token),
    body: form,
  });

  assert(response.ok, `image upload failed: ${response.status}`);
  assert(json?.success === true, 'image upload payload invalid');
  assert(json?.data?.url?.startsWith('/uploads/products/'), 'image upload URL invalid');

  return json.data;
}

async function waitForServices() {
  const deadline = Date.now() + 420000;
  let lastError = 'services not ready';

  while (Date.now() < deadline) {
    try {
      const backendHealth = await fetch(`${backendBaseUrl}/health`, {
        signal: AbortSignal.timeout(5000),
      });
      const frontendHome = await fetch(`${frontendBaseUrl}`, {
        signal: AbortSignal.timeout(5000),
      });
      const categoriesHealth = await fetch(`${frontendBaseUrl}/api/categories`, {
        signal: AbortSignal.timeout(5000),
      });
      if (backendHealth.ok && frontendHome.ok && categoriesHealth.ok) {
        return;
      }

      lastError = `health=${backendHealth.status}, frontend=${frontendHome.status}, categories=${categoriesHealth.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }

    await new Promise((resolve) => setTimeout(resolve, 3000));
  }

  throw new Error(`services failed to become ready after restart: ${lastError}`);
}

function runDockerCompose(args) {
  const composeArgs = ['compose', '--env-file', '.env.docker.example', ...args];
  const result = spawnSync('docker', composeArgs, {
    cwd: repoRoot,
    encoding: 'utf-8',
    stdio: 'pipe',
  });

  if (result.status !== 0) {
    throw new Error(
      `docker ${composeArgs.join(' ')} failed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
    );
  }

  return result.stdout.trim();
}

function queryPostgresSingleValue(sql) {
  const composeArgs = [
    'compose',
    '--env-file',
    '.env.docker.example',
    'exec',
    '-T',
    'postgres',
    'psql',
    '-U',
    'campus_market',
    '-d',
    'campus_market',
    '-tAc',
    sql,
  ];
  const result = spawnSync('docker', composeArgs, {
    cwd: repoRoot,
    encoding: 'utf-8',
    stdio: 'pipe',
  });

  if (result.status !== 0) {
    throw new Error(
      `docker ${composeArgs.join(' ')} failed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
    );
  }

  return result.stdout.trim();
}

async function writeFinalReport(error = null) {
  const report = await reporter.finalize({ error });
  process.stdout.write(`\n[acceptance] total checks: ${report.totals.total}\n`);
  process.stdout.write('[acceptance] report written: reports/acceptance-report.json\n');
  process.stdout.write('[acceptance] summary written: reports/acceptance-summary.md\n');
  return report;
}

async function main() {
  logStep('verify frontend/backend connectivity through nginx and backend');
  // 测试用例：验证前端首页可以通过 nginx 正常访问。
  await runCheck('frontend home', async () => {
    const homeResponse = await fetch(`${frontendBaseUrl}`);
    assert(homeResponse.ok, `frontend home failed: ${homeResponse.status}`);
    return {
      detail: `HTTP ${homeResponse.status}`,
    };
  });

  // 测试用例：验证后端健康检查接口正常返回。
  await runCheck('backend health', async () => {
    const backendHealth = await requestJson(`${backendBaseUrl}/health`);
    assert(backendHealth.response.ok, `backend health failed: ${backendHealth.response.status}`);
    return {
      detail: `HTTP ${backendHealth.response.status}`,
    };
  });

  // 测试用例：验证前端 nginx 可以正确代理 /api 请求到后端（同时兼容 size 与 limit 参数）。
  await runCheck('nginx /api proxy', async () => {
    const latestViaFrontend = await requestJson(`${frontendBaseUrl}/api/products/latest?size=5`);
    assert(
      latestViaFrontend.response.ok,
      `frontend latest failed: ${latestViaFrontend.response.status}`,
    );
    assert(latestViaFrontend.json?.success === true, 'frontend latest payload invalid');
    return {
      detail: `HTTP ${latestViaFrontend.response.status}`,
    };
  });

  // 测试用例：验证 Docker 初始化后分类列表已成功写入数据库。
  await runCheck('category list', async () => {
    const categoriesViaFrontend = await requestJson(`${frontendBaseUrl}/api/categories`);
    assert(
      categoriesViaFrontend.response.ok,
      `categories failed: ${categoriesViaFrontend.response.status}`,
    );
    assert(categoriesViaFrontend.json?.success === true, 'categories payload invalid');
    assert(
      (categoriesViaFrontend.json?.data?.length ?? 0) > 0,
      'category list should not be empty after docker initialization',
    );
    return {
      detail: `${categoriesViaFrontend.json?.data?.length ?? 0} categories`,
    };
  });

  // 测试用例：验证 Go 迁移器已记录基线、完整性、订单约束和反馈表迁移。
  await runCheck('schema migration state', async () => {
    const appliedMigrationsBefore = Number(
      queryPostgresSingleValue(
        `SELECT COUNT(*) FROM "schema_migrations" WHERE version IN ('0001_baseline', '0002_integrity_constraints', '0003_order_integrity_and_contact_snapshot', '0004_order_reports')`,
      ),
    );
    assert(
      appliedMigrationsBefore === 4,
      `expected four schema migrations in schema_migrations, got ${appliedMigrationsBefore}`,
    );
    return {
      detail: `migrations=${appliedMigrationsBefore}`,
    };
  });

  // 负向测试用例：未登录访问受保护接口必须返回 401。
  await runCheck('protected endpoint guard', async () => {
    const unauthorizedMe = await requestJson(`${frontendBaseUrl}/api/auth/me`);
    assert(
      unauthorizedMe.response.status === 401,
      `unauthorized me expected 401, got ${unauthorizedMe.response.status}`,
    );
    return {
      detail: `HTTP ${unauthorizedMe.response.status}`,
    };
  });

  // 负向测试用例：未认证创建商品必须被拒绝。
  await runCheck('unauthenticated create product blocked', async () => {
    const invalidProduct = await requestJson(`${frontendBaseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: '',
        description: '',
        price: -1,
        location: '',
        images: [],
      }),
    });
    assert(
      invalidProduct.response.status === 401,
      `unauthenticated create expected 401, got ${invalidProduct.response.status}`,
    );
    return {
      detail: `HTTP ${invalidProduct.response.status}`,
    };
  });

  logStep('run negative regression cases for auth and query validation');
  // 负向测试用例：未知账号登录必须返回 401。
  await runCheck('negative regression: unknown login rejected', async () => {
    const invalidLogin = await requestJson(`${frontendBaseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        studentId: '20999999',
        password: 'WrongPassw0rd!',
      }),
    });

    assertErrorResponse(invalidLogin, 401, '学号或密码错误', 'unknown login');
    return {
      detail: `HTTP ${invalidLogin.response.status}`,
    };
  });

  // 负向测试用例：注册时使用非法手机号必须返回 400。
  await runCheck('negative regression: invalid register phone rejected', async () => {
    const invalidRegister = await requestJson(`${frontendBaseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        studentId: '20269999',
        password: 'Passw0rd!',
        phone: '12000000000',
        name: 'Invalid Phone',
      }),
    });

    assertErrorResponse(invalidRegister, 400, '手机号格式不正确', 'invalid register phone');
    return {
      detail: `HTTP ${invalidRegister.response.status}`,
    };
  });

  // 负向测试用例：没有 refresh cookie 刷新令牌必须返回 401。
  await runCheck('negative regression: refresh without cookie rejected', async () => {
    const refreshWithoutCookie = await requestJson(`${frontendBaseUrl}/api/auth/refresh`, {
      method: 'POST',
    });

    assertErrorResponse(
      refreshWithoutCookie,
      401,
      '未提供 refresh token',
      'refresh without cookie',
    );
    return {
      detail: `HTTP ${refreshWithoutCookie.response.status}`,
    };
  });

  // 负向测试用例：商品分页参数非法必须返回 400。
  await runCheck('negative regression: invalid product page query rejected', async () => {
    const invalidProductPage = await requestJson(`${frontendBaseUrl}/api/products?page=-1&size=20`);

    assertErrorResponse(invalidProductPage, 400, 'page 必须大于等于 0', 'invalid product page');
    return {
      detail: `HTTP ${invalidProductPage.response.status}`,
    };
  });

  logStep('register seller and buyer, then verify login and refresh cookie');
  // 测试用例：注册卖家账号并保存业务 ID。
  const seller = await runCheck('register seller', async () => {
    const registeredSeller = await registerUser('2026', 'Docker Seller');
    return {
      value: registeredSeller,
      detail: `userId=${registeredSeller.user.id}`,
      businessIds: {
        userId: registeredSeller.user.id,
        studentId: registeredSeller.studentId,
      },
    };
  });

  // 测试用例：注册买家账号并保存业务 ID。
  const buyer = await runCheck('register buyer', async () => {
    const registeredBuyer = await registerUser('2025', 'Docker Buyer');
    return {
      value: registeredBuyer,
      detail: `userId=${registeredBuyer.user.id}`,
      businessIds: {
        userId: registeredBuyer.user.id,
        studentId: registeredBuyer.studentId,
      },
    };
  });

  // 测试用例：卖家使用正确账号密码登录并获取令牌。
  const login = await runCheck('login', async () => {
    const loginResult = await loginUser(seller.studentId, seller.password);
    assert(loginResult.user.id === seller.user.id, 'login returned unexpected seller');
    assert(loginResult.setCookie.includes('refreshToken='), 'refresh token cookie missing');
    assert(
      !loginResult.setCookie.includes('Secure'),
      'refresh token cookie should not be Secure for local HTTP docker validation',
    );
    return {
      value: loginResult,
      detail: `userId=${loginResult.user.id}`,
      businessIds: {
        userId: loginResult.user.id,
        studentId: seller.studentId,
      },
    };
  });

  // 测试用例：验证登录后 refresh cookie 已存在且适用于本地 HTTP。
  await runCheck('refresh cookie', async () => ({
    detail: 'present and usable over local HTTP',
    businessIds: {
      userId: login.user.id,
    },
  }));

  // 测试用例：使用 JWT 访问当前用户接口并校验身份。
  await runCheck('JWT authenticated endpoint', async () => {
    const meWithJwt = await requestJson(`${frontendBaseUrl}/api/auth/me`, {
      headers: authHeaders(login.token),
    });
    assert(meWithJwt.response.ok, `me with token failed: ${meWithJwt.response.status}`);
    assert(meWithJwt.json?.data?.studentId === seller.studentId, 'me endpoint returned wrong user');
    return {
      detail: `studentId=${meWithJwt.json.data.studentId}`,
      businessIds: {
        userId: login.user.id,
        studentId: meWithJwt.json.data.studentId,
      },
    };
  });

  // 测试用例：使用 refresh cookie 交换新的访问令牌。
  await runCheck('refresh token exchange', async () => {
    const refreshWithCookie = await requestJson(`${frontendBaseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: login.setCookie.split(';')[0],
      },
    });
    assert(refreshWithCookie.response.ok, `refresh failed: ${refreshWithCookie.response.status}`);
    assert(
      refreshWithCookie.json?.data?.token,
      'refresh token exchange did not return new access token',
    );
    return {
      detail: 'success',
      businessIds: {
        userId: login.user.id,
      },
    };
  });

  logStep('upload image and verify /uploads through nginx');
  // 测试用例：卖家上传商品图片并获取上传结果。
  const uploadedImage = await runCheck('upload product image', async () => {
    const image = await uploadProductImage(seller.token);
    return {
      value: image,
      detail: image.url,
      businessIds: {
        filename: image.filename,
      },
    };
  });

  // 测试用例：验证 nginx 可以代理访问已上传图片。
  await runCheck('nginx /uploads proxy', async () => {
    const uploadedViaFrontend = await fetch(`${frontendBaseUrl}${uploadedImage.url}`);
    assert(
      uploadedViaFrontend.ok,
      `uploaded image via frontend failed: ${uploadedViaFrontend.status}`,
    );
    return {
      detail: `HTTP ${uploadedViaFrontend.status}`,
      businessIds: {
        filename: uploadedImage.filename,
      },
    };
  });

  // 测试用例：验证后端静态文件路由可以访问已上传图片。
  await runCheck('api uploads static route', async () => {
    const uploadedViaBackend = await fetch(`${backendBaseUrl}${uploadedImage.url}`);
    assert(
      uploadedViaBackend.ok,
      `uploaded image via backend failed: ${uploadedViaBackend.status}`,
    );
    return {
      detail: `HTTP ${uploadedViaBackend.status}`,
      businessIds: {
        filename: uploadedImage.filename,
      },
    };
  });

  // 测试用例：验证上传文件可通过对象存储代理读回且携带 trace id。
  await runCheck('upload object storage readback', async () => {
    const objectResponse = await fetch(`${frontendBaseUrl}${uploadedImage.url}`);
    assert(objectResponse.ok, `uploaded object missing via /uploads: ${objectResponse.status}`);
    const requestId = objectResponse.headers.get('x-request-id') || '';
    assert(requestId.length > 0, 'missing X-Request-ID trace header on upload response');
    return {
      detail: `${uploadedImage.filename} (trace=${requestId})`,
      businessIds: {
        filename: uploadedImage.filename,
      },
    };
  });

  // 测试用例：验证缺失对象访问返回 404（避免返回 200 空响应）。
  await runCheck('missing upload returns 404', async () => {
    const missingUpload = await fetch(
      `${frontendBaseUrl}/uploads/products/does-not-exist-acceptance.png`,
    );
    assert(
      missingUpload.status === 404,
      `missing upload expected 404, got ${missingUpload.status}`,
    );
    return {
      detail: `HTTP ${missingUpload.status}`,
    };
  });

  // 测试用例：验证预签名直传（/api/upload/presign -> /minio/ PUT -> /api/upload/complete）与 AVIF/WebP 协商。
  const presignedUpload = await runCheck('presigned direct upload via /minio', async () => {
    const filePath = path.join(repoRoot, 'frontend', 'public', 'images', 'market-favicon.png');
    const fileBuffer = await readFile(filePath);

    const presign = await requestJson(
      `${frontendBaseUrl}/api/upload/presign?kind=products&filename=market-favicon.png`,
      {
        method: 'POST',
        headers: authHeaders(seller.token),
      },
    );
    assert(presign.response.ok, `presign failed: ${presign.response.status} ${presign.text}`);
    assert(presign.json?.data?.uploadUrl?.includes('/minio/'), 'presign uploadUrl missing /minio/');

    const putResp = await fetch(presign.json.data.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: fileBuffer,
    });
    assert(putResp.ok, `presigned PUT via /minio failed: ${putResp.status}`);

    const complete = await requestJson(`${frontendBaseUrl}/api/upload/complete`, {
      method: 'POST',
      headers: authHeaders(seller.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ kind: 'products', filename: presign.json.data.filename }),
    });
    assert(complete.response.ok, `upload complete failed: ${complete.response.status}`);
    assert(complete.json?.data?.url?.startsWith('/uploads/products/'), 'complete url invalid');

    const readback = await fetch(`${frontendBaseUrl}${complete.json.data.url}`);
    assert(readback.ok, `presigned object readback failed: ${readback.status}`);
    const varyHeader = readback.headers.get('vary') || '';
    assert(varyHeader.toLowerCase().includes('accept'), `expected Vary: Accept, got ${varyHeader}`);
    assert(
      (readback.headers.get('x-content-type-options') || '').toLowerCase() === 'nosniff',
      'expected X-Content-Type-Options: nosniff on served upload',
    );

    let negotiatedType = '';
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      const negotiated = await fetch(`${frontendBaseUrl}${complete.json.data.url}`, {
        headers: { Accept: 'image/avif,image/webp,*/*' },
      });
      negotiatedType = negotiated.headers.get('content-type') || '';
      if (negotiatedType.includes('image/avif') || negotiatedType.includes('image/webp')) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    assert(
      negotiatedType.includes('image/avif') || negotiatedType.includes('image/webp'),
      `expected negotiated AVIF/WebP derivative from worker, got ${negotiatedType}`,
    );

    return {
      value: complete.json.data,
      detail: `${complete.json.data.filename} (${negotiatedType})`,
      businessIds: {
        filename: complete.json.data.filename,
      },
    };
  });

  // 测试用例：更新卖家扩展资料字段并验证公开资料与 /auth/me 持久化。
  await runCheck('user profile extended fields persistence', async () => {
    const updateProfile = await requestJson(`${frontendBaseUrl}/api/users/me`, {
      method: 'PUT',
      headers: authHeaders(seller.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        name: 'Docker Seller',
        campus: '紫金港校区',
        major: '软件工程',
        grade: '2024级',
        bio: 'Docker acceptance profile bio',
      }),
    });
    assert(updateProfile.response.ok, `update profile failed: ${updateProfile.response.status}`);

    const publicProfile = await requestJson(`${frontendBaseUrl}/api/users/${seller.user.id}`);
    assert(publicProfile.response.ok, `get profile failed: ${publicProfile.response.status}`);
    assert(
      publicProfile.json?.data?.profile?.campus === '紫金港校区' &&
        publicProfile.json?.data?.profile?.major === '软件工程' &&
        publicProfile.json?.data?.profile?.grade === '2024级' &&
        publicProfile.json?.data?.profile?.bio === 'Docker acceptance profile bio',
      `extended profile fields did not persist: ${publicProfile.text}`,
    );
    return {
      detail: 'campus/major/grade/bio persisted',
      businessIds: {
        userId: seller.user.id,
      },
    };
  });

  logStep('create, query, update, and re-query product');
  // 测试用例：卖家创建商品并保存商品 ID。
  const createdProduct = await runCheck('create product', async () => {
    const createProduct = await requestJson(`${frontendBaseUrl}/api/products`, {
      method: 'POST',
      headers: authHeaders(seller.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        title: 'Docker Acceptance Product',
        description: 'Created during docker acceptance validation.',
        price: 88,
        originalPrice: 128,
        location: 'Library Gate',
        images: [uploadedImage.url],
      }),
    });
    assert(createProduct.response.ok, `create product failed: ${createProduct.response.status}`);
    assert(createProduct.json?.success === true, 'create product payload invalid');
    return {
      value: createProduct.json.data,
      detail: `productId=${createProduct.json.data.id}`,
      businessIds: {
        productId: createProduct.json.data.id,
      },
    };
  });

  // 测试用例：验证商品列表包含刚创建的商品。
  await runCheck('product list contains new product', async () => {
    const productList = await requestJson(
      `${frontendBaseUrl}/api/products?page=0&size=20&sort=latest`,
    );
    assert(productList.response.ok, `product list failed: ${productList.response.status}`);
    const listedProduct = productList.json?.data?.content?.find(
      (product) => product.id === createdProduct.id,
    );
    assert(listedProduct, 'created product missing from product list');
    return {
      detail: `productId=${createdProduct.id}`,
      businessIds: {
        productId: createdProduct.id,
      },
    };
  });

  // 测试用例：验证商品详情接口返回刚创建的商品。
  await runCheck('product detail', async () => {
    const productDetail = await requestJson(`${frontendBaseUrl}/api/products/${createdProduct.id}`);
    assert(productDetail.response.ok, `product detail failed: ${productDetail.response.status}`);
    assert(
      productDetail.json?.data?.id === createdProduct.id,
      'product detail returned wrong product',
    );
    return {
      detail: `productId=${productDetail.json.data.id}`,
      businessIds: {
        productId: productDetail.json.data.id,
      },
    };
  });

  // 负向测试用例：查询不存在的商品必须返回 404。
  await runCheck('negative regression: missing product detail returns 404', async () => {
    const missingProduct = await requestJson(`${frontendBaseUrl}/api/products/999999999`);

    assertErrorResponse(missingProduct, 404, '商品不存在', 'missing product detail');
    return {
      detail: `HTTP ${missingProduct.response.status}`,
    };
  });

  // 测试用例：卖家更新商品信息并校验更新结果。
  await runCheck('update product', async () => {
    const updateProduct = await requestJson(
      `${frontendBaseUrl}/api/products/${createdProduct.id}`,
      {
        method: 'PUT',
        headers: authHeaders(seller.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: 'Docker Acceptance Product Updated',
          price: 99,
          description: 'Updated during docker acceptance validation.',
          location: 'North Gate',
          images: [uploadedImage.url],
        }),
      },
    );
    assert(updateProduct.response.ok, `update product failed: ${updateProduct.response.status}`);
    assert(
      updateProduct.json?.data?.title === 'Docker Acceptance Product Updated',
      'product update did not persist',
    );
    return {
      detail: `newPrice=${updateProduct.json.data.price}`,
      businessIds: {
        productId: createdProduct.id,
      },
    };
  });

  // 负向测试用例：买家不能修改卖家的商品。
  await runCheck('negative regression: buyer cannot update seller product', async () => {
    const forbiddenUpdate = await requestJson(
      `${frontendBaseUrl}/api/products/${createdProduct.id}`,
      {
        method: 'PUT',
        headers: authHeaders(buyer.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: 'Forbidden Buyer Update',
          price: 89,
          description: 'Buyer should not be able to edit seller product.',
          location: 'South Gate',
          images: [uploadedImage.url],
        }),
      },
    );

    assertErrorResponse(forbiddenUpdate, 403, '无权修改此商品', 'buyer update seller product');
    return {
      detail: `HTTP ${forbiddenUpdate.response.status}`,
      businessIds: {
        productId: createdProduct.id,
        userId: buyer.user.id,
      },
    };
  });

  // 负向测试用例：买家不能删除卖家的商品。
  await runCheck('negative regression: buyer cannot delete seller product', async () => {
    const forbiddenDelete = await requestJson(
      `${frontendBaseUrl}/api/products/${createdProduct.id}`,
      {
        method: 'DELETE',
        headers: authHeaders(buyer.token),
      },
    );

    assertErrorResponse(forbiddenDelete, 403, '无权删除此商品', 'buyer delete seller product');
    return {
      detail: `HTTP ${forbiddenDelete.response.status}`,
      businessIds: {
        productId: createdProduct.id,
        userId: buyer.user.id,
      },
    };
  });

  // 测试用例：验证卖家我的商品列表包含刚创建的商品。
  await runCheck('seller my products', async () => {
    const myProducts = await requestJson(`${frontendBaseUrl}/api/products/my`, {
      headers: authHeaders(seller.token),
    });
    assert(myProducts.response.ok, `my products failed: ${myProducts.response.status}`);
    assert(
      myProducts.json?.data?.some((product) => product.id === createdProduct.id),
      'my products missing created product',
    );
    return {
      detail: `contains productId=${createdProduct.id}`,
      businessIds: {
        productId: createdProduct.id,
        userId: seller.user.id,
      },
    };
  });

  // 负向测试用例：已登录用户提交非法商品数据必须返回 400。
  await runCheck('validation error response', async () => {
    const invalidCreateWithToken = await requestJson(`${frontendBaseUrl}/api/products`, {
      method: 'POST',
      headers: authHeaders(seller.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        title: 'Bad Product',
        description: 'bad',
        price: -1,
        location: 'X',
        images: [],
      }),
    });
    assert(
      invalidCreateWithToken.response.status === 400,
      `invalid create expected 400, got ${invalidCreateWithToken.response.status}`,
    );
    return {
      detail: `HTTP ${invalidCreateWithToken.response.status}`,
      businessIds: {
        userId: seller.user.id,
      },
    };
  });

  // 测试用例：验证 Meilisearch 分面、拼写容错检索与搜索建议。
  await runCheck('meilisearch facets, typo tolerance, and suggestions', async () => {
    let matchedSearch = null;
    let matchedSuggestions = null;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      const typoSearch = await requestJson(
        `${frontendBaseUrl}/api/products?keyword=Acceptnce&page=0&size=20`,
      );
      const suggestions = await requestJson(
        `${frontendBaseUrl}/api/products/suggestions?q=Docker&limit=5`,
      );
      const hits = typoSearch.json?.data?.content || [];
      const facets = typoSearch.json?.data?.facets;
      const suggestionItems = suggestions.json?.data || [];
      if (
        typoSearch.response.ok &&
        hits.some((item) => item.id === createdProduct.id) &&
        facets &&
        Object.keys(facets.location || {}).length > 0 &&
        suggestions.response.ok &&
        suggestionItems.some((item) => item.id > 0 && String(item.title || '').length > 0)
      ) {
        matchedSearch = typoSearch.json.data;
        matchedSuggestions = suggestionItems;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 800));
    }

    assert(matchedSearch, 'Meilisearch typo query did not return created product with facets');
    assert(matchedSuggestions, 'Meilisearch suggestions did not return hydrated items');
    return {
      detail: `hits=${matchedSearch.content.length}, suggestions=${matchedSuggestions.length}`,
      businessIds: {
        productId: createdProduct.id,
      },
    };
  });

  // 测试用例：验证聊天会话聚合信息、图片消息类型持久化与已读标记。
  await runCheck('chat session hydration and image message', async () => {
    const startChat = await requestJson(`${frontendBaseUrl}/api/chat/start`, {
      method: 'POST',
      headers: authHeaders(buyer.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ productId: createdProduct.id }),
    });
    assert(startChat.response.ok, `start chat failed: ${startChat.response.status}`);
    assert(
      startChat.json?.data?.partnerId === seller.user.id && startChat.json?.data?.productTitle,
      `chat session missing hydrated fields: ${startChat.text}`,
    );
    const sessionId = startChat.json.data.id;

    const sendImage = await requestJson(`${frontendBaseUrl}/api/chat/messages`, {
      method: 'POST',
      headers: authHeaders(buyer.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        sessionId,
        type: 'IMAGE',
        content: presignedUpload.url,
      }),
    });
    assert(sendImage.response.ok, `send image message failed: ${sendImage.response.status}`);
    assert(sendImage.json?.data?.type === 'IMAGE', 'image message type did not persist as IMAGE');

    const sellerSessions = await requestJson(`${frontendBaseUrl}/api/chat/sessions`, {
      headers: authHeaders(seller.token),
    });
    assert(sellerSessions.response.ok, `list sessions failed: ${sellerSessions.response.status}`);
    const matchedSession = (sellerSessions.json?.data || []).find((s) => s.id === sessionId);
    assert(matchedSession, 'seller sessions missing created session');
    assert(
      matchedSession.partnerId === buyer.user.id &&
        matchedSession.unreadCount >= 1 &&
        matchedSession.lastMessage?.type === 'IMAGE',
      `seller session hydration incomplete: ${JSON.stringify(matchedSession)}`,
    );

    const markRead = await requestJson(`${frontendBaseUrl}/api/chat/sessions/${sessionId}/read`, {
      method: 'POST',
      headers: authHeaders(seller.token),
    });
    assert(markRead.response.ok, `mark read failed: ${markRead.response.status}`);

    return {
      detail: `sessionId=${sessionId}, type=IMAGE`,
      businessIds: {
        sessionId,
        productId: createdProduct.id,
      },
    };
  });

  logStep('create and complete the minimal order loop');
  // 负向测试用例：创建订单时联系电话非法必须返回 400。
  await runCheck('negative regression: order invalid contact phone rejected', async () => {
    const invalidOrderPhone = await requestJson(`${frontendBaseUrl}/api/orders`, {
      method: 'POST',
      headers: authHeaders(buyer.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        productId: createdProduct.id,
        meetLocation: 'Cafeteria',
        contactPhone: '12000000000',
        contactName: 'Docker Buyer',
        remark: 'invalid phone regression',
      }),
    });

    assertErrorResponse(invalidOrderPhone, 400, '手机号格式不正确', 'order invalid contact phone');
    return {
      detail: `HTTP ${invalidOrderPhone.response.status}`,
      businessIds: {
        productId: createdProduct.id,
        userId: buyer.user.id,
      },
    };
  });

  // 负向测试用例：卖家不能购买自己发布的商品。
  await runCheck('negative regression: seller cannot buy own product', async () => {
    const selfOrder = await requestJson(`${frontendBaseUrl}/api/orders`, {
      method: 'POST',
      headers: authHeaders(seller.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        productId: createdProduct.id,
        meetLocation: 'Cafeteria',
        contactPhone: seller.phone,
        contactName: 'Docker Seller',
        remark: 'self order regression',
      }),
    });

    assertErrorResponse(selfOrder, 400, '不能购买自己的商品', 'seller buy own product');
    return {
      detail: `HTTP ${selfOrder.response.status}`,
      businessIds: {
        productId: createdProduct.id,
        userId: seller.user.id,
      },
    };
  });

  // 测试用例：买家创建订单并保存订单 ID。
  const createdOrder = await runCheck('create order', async () => {
    const createOrder = await requestJson(`${frontendBaseUrl}/api/orders`, {
      method: 'POST',
      headers: authHeaders(buyer.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        productId: createdProduct.id,
        meetLocation: 'Cafeteria',
        contactPhone: buyer.phone,
        contactName: 'Docker Buyer',
        remark: 'acceptance test order',
      }),
    });
    assert(createOrder.response.ok, `create order failed: ${createOrder.response.status}`);
    assert(createOrder.json?.success === true, 'create order payload invalid');
    return {
      value: createOrder.json.data,
      detail: `orderId=${createOrder.json.data.id}`,
      businessIds: {
        orderId: createOrder.json.data.id,
        productId: createdProduct.id,
      },
    };
  });

  // 测试用例：验证买家订单列表包含刚创建的订单且带聚合展示字段。
  await runCheck('buyer order list', async () => {
    const buyerOrders = await requestJson(`${frontendBaseUrl}/api/orders/me`, {
      headers: authHeaders(buyer.token),
    });
    assert(buyerOrders.response.ok, `buyer orders failed: ${buyerOrders.response.status}`);
    const matchedOrder = buyerOrders.json?.data?.find((order) => order.id === createdOrder.id);
    assert(matchedOrder, 'buyer order list missing order');
    assert(
      matchedOrder.productTitle && matchedOrder.sellerName && matchedOrder.buyerName,
      `buyer order missing hydrated fields: ${JSON.stringify(matchedOrder)}`,
    );
    return {
      detail: `contains orderId=${createdOrder.id}`,
      businessIds: {
        orderId: createdOrder.id,
        userId: buyer.user.id,
      },
    };
  });

  // 测试用例：验证卖家销售订单列表包含刚创建的订单且带聚合展示字段。
  await runCheck('seller sales list', async () => {
    const sellerOrders = await requestJson(`${frontendBaseUrl}/api/orders/my/sales`, {
      headers: authHeaders(seller.token),
    });
    assert(sellerOrders.response.ok, `seller orders failed: ${sellerOrders.response.status}`);
    const matchedOrder = sellerOrders.json?.data?.find((order) => order.id === createdOrder.id);
    assert(matchedOrder, 'seller sales list missing order');
    assert(
      matchedOrder.productTitle && matchedOrder.buyerName && matchedOrder.sellerName,
      `seller order missing hydrated fields: ${JSON.stringify(matchedOrder)}`,
    );
    return {
      detail: `contains orderId=${createdOrder.id}`,
      businessIds: {
        orderId: createdOrder.id,
        userId: seller.user.id,
      },
    };
  });

  // 负向测试用例：预订中的商品不能被卖家重新上架。
  await runCheck('negative regression: reserved product cannot be relisted', async () => {
    const relist = await requestJson(
      `${frontendBaseUrl}/api/products/${createdProduct.id}/status`,
      {
        method: 'PATCH',
        headers: authHeaders(seller.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: 'ON_SALE' }),
      },
    );
    assert(
      [400, 409].includes(relist.response.status),
      `relist expected 400/409, got ${relist.response.status}`,
    );
    const currentProduct = await requestJson(
      `${frontendBaseUrl}/api/products/${createdProduct.id}`,
    );
    assert(
      currentProduct.json?.data?.status === 'RESERVED',
      'relist changed reserved product status',
    );
    return {
      detail: `HTTP ${relist.response.status}, status=${currentProduct.json.data.status}`,
      businessIds: { productId: createdProduct.id, orderId: createdOrder.id },
    };
  });

  // 测试用例：从订单入口建立的会话必须固定到订单双方。
  await runCheck('order chat targets exact participants', async () => {
    const chat = await requestJson(`${frontendBaseUrl}/api/orders/${createdOrder.id}/chat`, {
      method: 'POST',
      headers: authHeaders(seller.token),
    });
    assert(chat.response.ok, `order chat failed: ${chat.response.status}`);
    assert(chat.json?.data?.buyerId === buyer.user.id, 'order chat selected a different buyer');
    assert(
      chat.json?.data?.productId === createdProduct.id,
      'order chat selected a different product',
    );
    return {
      detail: `sessionId=${chat.json.data.id}, buyerId=${chat.json.data.buyerId}`,
      businessIds: { sessionId: chat.json.data.id, orderId: createdOrder.id },
    };
  });

  // 测试用例：订单联系人快照和反馈记录可由当事人直接回查。
  await runCheck('order contact snapshot and report', async () => {
    const detail = await requestJson(`${frontendBaseUrl}/api/orders/${createdOrder.id}`, {
      headers: authHeaders(buyer.token),
    });
    assert(detail.response.ok, `order detail snapshot failed: ${detail.response.status}`);
    assert(detail.json?.data?.contactName === 'Docker Buyer', 'contact name snapshot missing');
    assert(detail.json?.data?.contactPhone === buyer.phone, 'contact phone snapshot missing');
    assert(detail.json?.data?.remark === 'acceptance test order', 'remark snapshot missing');

    const report = await requestJson(`${frontendBaseUrl}/api/orders/${createdOrder.id}/reports`, {
      method: 'POST',
      headers: authHeaders(buyer.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ reason: '自动验收反馈' }),
    });
    assert(report.response.ok, `order report failed: ${report.response.status}`);
    assert(report.json?.data?.id > 0, 'order report id missing');
    assert(report.json?.data?.orderId === createdOrder.id, 'order report order id mismatch');
    return {
      detail: `reportId=${report.json.data.id}`,
      businessIds: { orderId: createdOrder.id, reportId: report.json.data.id },
    };
  });

  // 负向测试用例：买家不能对订单执行发货操作。
  await runCheck('negative regression: buyer cannot ship order', async () => {
    const forbiddenShip = await requestJson(
      `${frontendBaseUrl}/api/orders/${createdOrder.id}/ship`,
      {
        method: 'POST',
        headers: authHeaders(buyer.token),
      },
    );

    assertErrorResponse(forbiddenShip, 403, '无权操作此订单', 'buyer ship order');
    return {
      detail: `HTTP ${forbiddenShip.response.status}`,
      businessIds: {
        orderId: createdOrder.id,
        userId: buyer.user.id,
      },
    };
  });

  // 负向测试用例：卖家不能对订单执行完成操作。
  await runCheck('negative regression: seller cannot complete order', async () => {
    const forbiddenComplete = await requestJson(
      `${frontendBaseUrl}/api/orders/${createdOrder.id}/complete`,
      {
        method: 'POST',
        headers: authHeaders(seller.token),
      },
    );

    assertErrorResponse(forbiddenComplete, 403, '无权操作此订单', 'seller complete order');
    return {
      detail: `HTTP ${forbiddenComplete.response.status}`,
      businessIds: {
        orderId: createdOrder.id,
        userId: seller.user.id,
      },
    };
  });

  // 测试用例：卖家发货后订单状态应变为 SHIPPED。
  await runCheck('ship order', async () => {
    const shipOrder = await requestJson(`${frontendBaseUrl}/api/orders/${createdOrder.id}/ship`, {
      method: 'POST',
      headers: authHeaders(seller.token),
    });
    assert(shipOrder.response.ok, `ship order failed: ${shipOrder.response.status}`);
    assert(shipOrder.json?.data?.status === 'SHIPPED', 'order status did not become SHIPPED');
    return {
      detail: shipOrder.json.data.status,
      businessIds: {
        orderId: createdOrder.id,
      },
    };
  });

  // 测试用例：买家完成订单后订单状态应变为 COMPLETED。
  await runCheck('complete order', async () => {
    const completeOrder = await requestJson(
      `${frontendBaseUrl}/api/orders/${createdOrder.id}/complete`,
      {
        method: 'POST',
        headers: authHeaders(buyer.token),
      },
    );
    assert(completeOrder.response.ok, `complete order failed: ${completeOrder.response.status}`);
    assert(
      completeOrder.json?.data?.status === 'COMPLETED',
      'order status did not become COMPLETED',
    );
    return {
      detail: completeOrder.json.data.status,
      businessIds: {
        orderId: createdOrder.id,
      },
    };
  });

  // 测试用例：查询订单详情并确认完成状态已持久化。
  await runCheck('order detail', async () => {
    const completedOrderDetail = await requestJson(
      `${frontendBaseUrl}/api/orders/${createdOrder.id}`,
      {
        headers: authHeaders(buyer.token),
      },
    );
    assert(
      completedOrderDetail.response.ok,
      `order detail failed: ${completedOrderDetail.response.status}`,
    );
    assert(
      completedOrderDetail.json?.data?.status === 'COMPLETED',
      'order detail did not persist completed status',
    );
    return {
      detail: completedOrderDetail.json.data.status,
      businessIds: {
        orderId: createdOrder.id,
      },
    };
  });

  // 测试用例：订单完成后商品状态应变为 SOLD。
  await runCheck('product sold state', async () => {
    const soldProductDetail = await requestJson(
      `${frontendBaseUrl}/api/products/${createdProduct.id}`,
    );
    assert(
      soldProductDetail.response.ok,
      `sold product detail failed: ${soldProductDetail.response.status}`,
    );
    assert(
      soldProductDetail.json?.data?.status === 'SOLD',
      'product status did not become SOLD after completing order',
    );
    return {
      detail: soldProductDetail.json.data.status,
      businessIds: {
        orderId: createdOrder.id,
        productId: createdProduct.id,
      },
    };
  });

  // 测试用例：登出后访问令牌与刷新会话应立即失效。
  await runCheck('logout revokes access token and refresh session', async () => {
    const freshLogin = await loginUser(buyer.studentId, buyer.password);
    const cookieHeader = freshLogin.setCookie.split(';')[0];

    const logoutResp = await requestJson(`${frontendBaseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: authHeaders(freshLogin.token, { Cookie: cookieHeader }),
    });
    assert(logoutResp.response.ok, `logout failed: ${logoutResp.response.status}`);

    const revokedMe = await requestJson(`${frontendBaseUrl}/api/auth/me`, {
      headers: authHeaders(freshLogin.token),
    });
    assert(
      revokedMe.response.status === 401,
      `revoked access token expected 401, got ${revokedMe.response.status}`,
    );

    const revokedRefresh = await requestJson(`${frontendBaseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: cookieHeader },
    });
    assert(
      revokedRefresh.response.status === 401,
      `revoked refresh cookie expected 401, got ${revokedRefresh.response.status}`,
    );
    return {
      detail: 'access token denylisted & refresh revoked',
      businessIds: {
        userId: buyer.user.id,
      },
    };
  });

  logStep('restart containers and verify persistence');
  // 测试用例：重启数据库、后端和前端容器后服务应恢复可用。
  await runCheck('docker restart', async () => {
    runDockerCompose(['restart', 'postgres', 'api', 'frontend']);
    await waitForServices();
    return {
      detail: 'postgres/api/frontend restarted',
    };
  });

  // 测试用例：重启后商品数据仍然存在。
  await runCheck('product persistence', async () => {
    const persistedProduct = await requestJson(
      `${frontendBaseUrl}/api/products/${createdProduct.id}`,
    );
    assert(
      persistedProduct.response.ok,
      `persisted product failed: ${persistedProduct.response.status}`,
    );
    assert(persistedProduct.json?.data?.id === createdProduct.id, 'product missing after restart');
    return {
      detail: `productId=${createdProduct.id}`,
      businessIds: {
        productId: createdProduct.id,
      },
    };
  });

  // 测试用例：重启后订单完成状态仍然存在。
  await runCheck('order persistence', async () => {
    const persistedOrder = await requestJson(`${frontendBaseUrl}/api/orders/${createdOrder.id}`, {
      headers: authHeaders(buyer.token),
    });
    assert(persistedOrder.response.ok, `persisted order failed: ${persistedOrder.response.status}`);
    assert(persistedOrder.json?.data?.status === 'COMPLETED', 'order status lost after restart');
    return {
      detail: persistedOrder.json.data.status,
      businessIds: {
        orderId: createdOrder.id,
      },
    };
  });

  // 测试用例：重启后已上传图片仍可从 MinIO 对象存储读回。
  await runCheck('upload object storage persistence', async () => {
    const persistedUpload = await fetch(`${frontendBaseUrl}${uploadedImage.url}`);
    assert(persistedUpload.ok, `uploaded object missing after restart: ${persistedUpload.status}`);
    return {
      detail: uploadedImage.filename,
      businessIds: {
        filename: uploadedImage.filename,
      },
    };
  });

  // 测试用例：重启后 Go 迁移器记录的 schema_migrations 仍然完整。
  await runCheck('schema migration persistence', async () => {
    const appliedMigrationsAfterRestart = Number(
      queryPostgresSingleValue(
        `SELECT COUNT(*) FROM "schema_migrations" WHERE version IN ('0001_baseline', '0002_integrity_constraints', '0003_order_integrity_and_contact_snapshot', '0004_order_reports')`,
      ),
    );
    assert(
      appliedMigrationsAfterRestart === 4,
      `expected four migrations after restart, got ${appliedMigrationsAfterRestart}`,
    );
    return {
      detail: `migrations=${appliedMigrationsAfterRestart}`,
    };
  });
}

main()
  .then(async () => {
    logStep('acceptance verification completed');
    await writeFinalReport();
  })
  .catch(async (error) => {
    try {
      await writeFinalReport(error);
    } catch (reportError) {
      process.stderr.write(
        `\n[acceptance] report write failed: ${reportError instanceof Error ? reportError.stack || reportError.message : String(reportError)}\n`,
      );
    }

    process.stderr.write(
      `\n[acceptance] FAILED: ${error instanceof Error ? error.stack || error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  });
