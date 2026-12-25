import { expect, test } from '@playwright/test';

function uniqueStudentId(prefix: string): string {
  return `${prefix}${String(Date.now()).slice(-6)}`;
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
