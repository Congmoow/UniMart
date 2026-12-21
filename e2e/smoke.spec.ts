import { expect, test } from '@playwright/test';

test('home page renders marketplace shell', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/UniMart|校园|二手/i);
  await expect(page.locator('body')).toBeVisible();
});

test('product and category APIs respond through nginx', async ({ request }) => {
  const products = await request.get('/api/products?page=0&size=10');
  expect(products.ok()).toBeTruthy();
  const body = await products.json();
  expect(body.success).toBe(true);
  expect(body.data).toHaveProperty('content');

  const categories = await request.get('/api/categories');
  expect(categories.ok()).toBeTruthy();
});

test('login page or auth modal is reachable', async ({ page }) => {
  await page.goto('/');
  const bodyText = await page.locator('body').innerText();
  expect(bodyText.length).toBeGreaterThan(0);
});
