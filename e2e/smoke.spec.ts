import { expect, test, type APIRequestContext } from '@playwright/test';

function uniqueStudentId(prefix: string): string {
  return `${prefix}${String(Date.now()).slice(-6)}`;
}

async function registerUser(request: APIRequestContext, studentId: string, name: string) {
  const response = await request.post('/api/auth/register', {
    data: { studentId, password: 'Password123', name },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).data as { token: string; user: { id: number } };
}

test('home page renders marketplace shell', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/UniMart|校园|二手/i);
  await expect(page.locator('body')).toBeVisible();
});

test('product, suggestion, and category APIs respond with trace headers through nginx', async ({
  request,
}) => {
  const products = await request.get('/api/products?page=0&size=10');
  expect(products.ok()).toBeTruthy();
  expect(products.headers()['x-request-id']).toBeTruthy();
  const body = await products.json();
  expect(body.success).toBe(true);
  expect(body.data).toHaveProperty('content');

  const suggestions = await request.get('/api/products/suggestions?q=test&limit=5');
  expect(suggestions.ok()).toBeTruthy();
  const suggestionBody = await suggestions.json();
  expect(suggestionBody.success).toBe(true);
  expect(Array.isArray(suggestionBody.data)).toBe(true);

  const categories = await request.get('/api/categories');
  expect(categories.ok()).toBeTruthy();
});

test('two clients exchange realtime chat messages over WebSocket', async ({ request, browser }) => {
  const sellerReg = await request.post('/api/auth/register', {
    data: { studentId: uniqueStudentId('2091'), password: 'Password123', name: 'E2E Seller' },
  });
  expect(sellerReg.ok()).toBeTruthy();
  const sellerToken = (await sellerReg.json()).data.token as string;

  const buyerReg = await request.post('/api/auth/register', {
    data: { studentId: uniqueStudentId('2092'), password: 'Password123', name: 'E2E Buyer' },
  });
  expect(buyerReg.ok()).toBeTruthy();
  const buyerToken = (await buyerReg.json()).data.token as string;

  const productResp = await request.post('/api/products', {
    headers: { Authorization: `Bearer ${sellerToken}` },
    data: {
      title: 'E2E Realtime Item',
      description: 'Verifies WebSocket push between two browsers',
      price: 42,
      location: '北门',
      images: [],
    },
  });
  expect(productResp.ok()).toBeTruthy();
  const productId = (await productResp.json()).data.id as number;

  const sessionResp = await request.post('/api/chat/start', {
    headers: { Authorization: `Bearer ${buyerToken}` },
    data: { productId },
  });
  expect(sessionResp.ok()).toBeTruthy();
  const sessionId = (await sessionResp.json()).data.id as number;

  const ticketResp = await request.post('/api/chat/ws-ticket', {
    headers: { Authorization: `Bearer ${sellerToken}` },
    data: { sessionId },
  });
  expect(ticketResp.ok()).toBeTruthy();
  const sellerWsTicket = (await ticketResp.json()).data.ticket as string;
  expect(sellerWsTicket).toBeTruthy();

  const sellerContext = await browser.newContext();
  const sellerPage = await sellerContext.newPage();
  await sellerPage.goto('/');

  const received = sellerPage.evaluate(
    ({ ticket, id }) =>
      new Promise<string[]>((resolve, reject) => {
        const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
        const socket = new WebSocket(
          `${protocol}://${window.location.host}/ws?ticket=${encodeURIComponent(ticket)}&sessionId=${id}`,
        );
        const events: string[] = [];
        const timer = window.setTimeout(() => {
          socket.close();
          reject(new Error(`timed out waiting for realtime events (got ${events.length})`));
        }, 8000);
        socket.onmessage = (event) => {
          events.push(String(event.data));
          if (events.length >= 2) {
            window.clearTimeout(timer);
            socket.close();
            resolve(events);
          }
        };
        socket.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error('websocket error'));
        };
      }),
    { ticket: sellerWsTicket, id: sessionId },
  );

  // Brief wait so the seller WS handshake completes before publishing the message.
  await sellerPage.waitForTimeout(400);

  const marker = `e2e-live-${Date.now()}`;
  const sendResp = await request.post('/api/chat/messages', {
    headers: { Authorization: `Bearer ${buyerToken}` },
    data: { sessionId, content: marker },
  });
  expect(sendResp.ok()).toBeTruthy();
  const sentMessageId = (await sendResp.json()).data.id as number;

  const recallResp = await request.post(`/api/chat/messages/${sentMessageId}/recall`, {
    headers: { Authorization: `Bearer ${buyerToken}` },
  });
  expect(recallResp.ok()).toBeTruthy();

  const rawPayloads = await received;
  expect(rawPayloads[0]).toContain(marker);
  expect(rawPayloads[1]).toContain('"type":"recall"');
  expect(rawPayloads[1]).toContain(String(sentMessageId));
  await sellerContext.close();
});

test('private pages clear cached data when the browser switches accounts', async ({
  request,
  page,
}) => {
  const suffix = String(Date.now()).slice(-6);
  const seller = await registerUser(request, `2088${suffix}1`, 'Cache Seller');
  const buyerA = await registerUser(request, `2088${suffix}2`, 'Cache Buyer A');
  await registerUser(request, `2088${suffix}3`, 'Cache Buyer B');
  const title = `Account isolation item ${suffix}`;

  const productResponse = await request.post('/api/products', {
    headers: { Authorization: `Bearer ${seller.token}` },
    data: {
      title,
      description: 'Verifies private query cache isolation between accounts',
      price: 18,
      location: '东门',
      images: [],
    },
  });
  expect(productResponse.ok()).toBeTruthy();
  const productId = (await productResponse.json()).data.id as number;

  const orderResponse = await request.post('/api/orders', {
    headers: { Authorization: `Bearer ${buyerA.token}` },
    data: {
      productId,
      meetLocation: '东门',
      contactName: 'Cache Buyer A',
      contactPhone: '13900000001',
    },
  });
  expect(orderResponse.ok()).toBeTruthy();
  const favoriteResponse = await request.post(`/api/favorites/${productId}`, {
    headers: { Authorization: `Bearer ${buyerA.token}` },
  });
  expect(favoriteResponse.ok()).toBeTruthy();

  async function login(studentId: string) {
    const loginButton = page.getByRole('button', { name: /登录/ }).first();
    await expect(loginButton).toBeVisible();
    await loginButton.click();
    await page.getByPlaceholder('请输入学号或手机号').fill(studentId);
    await page.getByPlaceholder('请输入密码', { exact: true }).fill('Password123');
    const loginResponse = page.waitForResponse((response) =>
      response.url().endsWith('/api/auth/login'),
    );
    await page.locator('form button[type="submit"]').filter({ hasText: '登录' }).click();
    expect((await (await loginResponse).json()).success).toBe(true);
  }

  await page.goto('/', { waitUntil: 'networkidle' });
  await login(`2088${suffix}2`);
  await page.getByRole('img', { name: 'User', exact: true }).first().hover();
  await page.getByRole('link', { name: '我的订单', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: '我的订单' })).toBeVisible();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await page.getByRole('img', { name: 'User', exact: true }).first().hover();
  await page.getByRole('link', { name: '我的收藏', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: '我的收藏' })).toBeVisible();
  await expect(page.getByText(title, { exact: true })).toBeVisible();

  await page.getByRole('img', { name: 'User', exact: true }).first().hover();
  await page.getByRole('button', { name: '退出登录', exact: true }).first().click();
  await expect(page.getByRole('button', { name: /登录/ }).first()).toBeVisible();

  await login(`2088${suffix}3`);
  await page.getByRole('img', { name: 'User', exact: true }).first().hover();
  await page.getByRole('link', { name: '我的订单', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: '我的订单' })).toBeVisible();
  await expect(page.getByText(title, { exact: true })).toHaveCount(0);
  await page.getByRole('img', { name: 'User', exact: true }).first().hover();
  await page.getByRole('link', { name: '我的收藏', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: '我的收藏' })).toBeVisible();
  await expect(page.getByText(title, { exact: true })).toHaveCount(0);
});

test('order interactions keep the correct participant and persist reports', async ({
  request,
  page,
}) => {
  const suffix = String(Date.now()).slice(-6);
  const seller = await registerUser(request, `2089${suffix}1`, 'Interaction Seller');
  const buyerA = await registerUser(request, `2089${suffix}2`, 'Interaction Buyer A');
  const buyerB = await registerUser(request, `2089${suffix}3`, 'Interaction Buyer B');
  const outsider = await registerUser(request, `2089${suffix}4`, 'Interaction Outsider');

  async function createProduct(title: string) {
    const response = await request.post('/api/products', {
      headers: { Authorization: `Bearer ${seller.token}` },
      data: {
        title,
        description: 'Interaction regression item',
        price: 28,
        location: '南门',
        images: [],
      },
    });
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data.id as number;
  }

  async function createOrder(token: string, productId: number) {
    const response = await request.post('/api/orders', {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        productId,
        meetLocation: '南门',
        contactName: 'Interaction User',
        contactPhone: '13900000002',
        remark: 'interaction regression',
      },
    });
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data as { id: number; productId: number };
  }

  const productA = await createProduct(`Order chat A ${suffix}`);
  const productB = await createProduct(`Order chat B ${suffix}`);
  const orderA = await createOrder(buyerA.token, productA);
  const orderB = await createOrder(buyerB.token, productB);

  await page.goto('/', { waitUntil: 'networkidle' });
  const sellerLoginButton = page.getByRole('button', { name: /登录/ }).first();
  await expect(sellerLoginButton).toBeVisible();
  await sellerLoginButton.click();
  await page.getByPlaceholder('请输入学号或手机号').fill(`2089${suffix}1`);
  await page.getByPlaceholder('请输入密码', { exact: true }).fill('Password123');
  const loginResponse = page.waitForResponse((response) =>
    response.url().endsWith('/api/auth/login'),
  );
  await page.locator('form button[type="submit"]').filter({ hasText: '登录' }).click();
  expect((await (await loginResponse).json()).success).toBe(true);

  await page.goto(`/order/${orderA.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: '联系对方', exact: true })).toBeVisible();
  const uiChatResponse = page.waitForResponse((response) =>
    response.url().endsWith(`/api/orders/${orderA.id}/chat`),
  );
  await page.getByRole('button', { name: '联系对方', exact: true }).click();
  const uiChatPayload = (await (await uiChatResponse).json()).data;
  await expect(page).toHaveURL(new RegExp(`/chat\\?sessionId=${uiChatPayload.id}$`));

  await page.goto(`/order/${orderA.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '举报 / 投诉', exact: true }).click();
  await page.locator('textarea').fill('商品与描述不符');
  const uiReportResponse = page.waitForResponse((response) =>
    response.url().endsWith(`/api/orders/${orderA.id}/reports`),
  );
  await page.getByRole('button', { name: '提交反馈', exact: true }).click();
  const uiReportPayload = (await (await uiReportResponse).json()).data;
  expect(uiReportPayload.id).toBeGreaterThan(0);
  await expect(
    page.getByText(new RegExp(`反馈记录已保存（编号 #${uiReportPayload.id}）`)),
  ).toBeVisible();

  const sellerChat = await request.post(`/api/orders/${orderA.id}/chat`, {
    headers: { Authorization: `Bearer ${seller.token}` },
  });
  expect(sellerChat.ok()).toBeTruthy();
  const sellerSession = (await sellerChat.json()).data;
  expect(sellerSession.buyerId).toBe(buyerA.user.id);
  expect(sellerSession.productId).toBe(orderA.productId);

  const secondSellerChat = await request.post(`/api/orders/${orderB.id}/chat`, {
    headers: { Authorization: `Bearer ${seller.token}` },
  });
  expect(secondSellerChat.ok()).toBeTruthy();
  expect((await secondSellerChat.json()).data.buyerId).toBe(buyerB.user.id);

  const directSession = await request.get(`/api/chat/sessions/${sellerSession.id}`, {
    headers: { Authorization: `Bearer ${seller.token}` },
  });
  expect(directSession.ok()).toBeTruthy();
  expect((await directSession.json()).data.buyerId).toBe(buyerA.user.id);

  const forbiddenSession = await request.get(`/api/chat/sessions/${sellerSession.id}`, {
    headers: { Authorization: `Bearer ${outsider.token}` },
  });
  expect(forbiddenSession.status()).toBe(403);

  const relist = await request.patch(`/api/products/${productA}/status`, {
    headers: { Authorization: `Bearer ${seller.token}` },
    data: { status: 'ON_SALE' },
  });
  expect([400, 409]).toContain(relist.status());

  const invalidReport = await request.post(`/api/orders/${orderA.id}/reports`, {
    headers: { Authorization: `Bearer ${buyerA.token}` },
    data: { reason: '   ' },
  });
  expect(invalidReport.status()).toBe(400);

  const report = await request.post(`/api/orders/${orderA.id}/reports`, {
    headers: { Authorization: `Bearer ${buyerA.token}` },
    data: { reason: '  商品与描述不符  ' },
  });
  expect(report.ok()).toBeTruthy();
  const reportPayload = (await report.json()).data;
  expect(reportPayload.reason).toBe('商品与描述不符');
  expect(reportPayload.orderId).toBe(orderA.id);

  const outsiderReport = await request.post(`/api/orders/${orderA.id}/reports`, {
    headers: { Authorization: `Bearer ${outsider.token}` },
    data: { reason: '无关用户反馈' },
  });
  expect(outsiderReport.status()).toBe(403);
});
