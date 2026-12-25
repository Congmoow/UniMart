/* global __VU */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const orderSuccesses = new Counter('flash_sale_order_successes');
const orderConflicts = new Counter('flash_sale_order_conflicts');
const browseLatency = new Trend('browse_latency_ms');

const base = __ENV.BASE_URL || 'http://localhost/api';

export const options = {
  scenarios: {
    browse_and_search: {
      executor: 'constant-vus',
      exec: 'browseScenario',
      vus: Number(__ENV.BROWSE_VUS || 8),
      duration: __ENV.DURATION || '15s',
    },
    concurrent_order_race: {
      executor: 'per-vu-iterations',
      exec: 'orderRaceScenario',
      vus: Number(__ENV.RACE_VUS || 8),
      iterations: 1,
      startTime: '2s',
    },
  },
  thresholds: {
    browse_latency_ms: ['p(95)<400'],
    flash_sale_order_successes: ['count==1'],
    flash_sale_order_conflicts: ['count>=1'],
  },
};

function registerAccount(prefix, idx) {
  const stamp = String(Date.now()).slice(-5);
  const studentId = `${prefix}${stamp}${String(idx).padStart(2, '0')}`;
  const resp = http.post(
    `${base}/auth/register`,
    JSON.stringify({
      studentId,
      password: 'Password123!',
      name: `LoadUser-${prefix}-${idx}`,
    }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  check(resp, { 'setup register 200': (r) => r.status === 200 });
  return resp.json('data.token');
}

export function setup() {
  const sellerToken = registerAccount('2080', 0);
  const prodResp = http.post(
    `${base}/products`,
    JSON.stringify({
      title: 'K6 Concurrent Race Item',
      description: 'Verifies FOR UPDATE oversell protection under concurrent VUs',
      price: 199,
      location: '北门',
      images: [],
    }),
    {
      headers: {
        Authorization: `Bearer ${sellerToken}`,
        'Content-Type': 'application/json',
      },
    },
  );
  check(prodResp, { 'setup product 200': (r) => r.status === 200 });
  const productId = prodResp.json('data.id');

  const raceVus = Number(__ENV.RACE_VUS || 8);
  const buyerTokens = [];
  for (let i = 1; i <= raceVus; i++) {
    buyerTokens.push(registerAccount('2081', i));
  }
  return { productId, buyerTokens };
}

export function browseScenario() {
  const res = http.get(`${base}/products?page=0&size=20`);
  browseLatency.add(res.timings.duration);
  check(res, { 'browse 200': (r) => r.status === 200 });

  const search = http.get(`${base}/products?keyword=${encodeURIComponent('K6')}&page=0&size=20`);
  check(search, { 'search 200': (r) => r.status === 200 });

  sleep(0.5);
}

export function orderRaceScenario(data) {
  const token = data.buyerTokens[(__VU - 1) % data.buyerTokens.length];
  const resp = http.post(
    `${base}/orders`,
    JSON.stringify({
      productId: data.productId,
      meetLocation: '图书馆南门',
      contactName: `Buyer-${__VU}`,
      contactPhone: '13900001234',
    }),
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    },
  );
  if (resp.status === 200) {
    orderSuccesses.add(1);
  } else if (resp.status === 400 || resp.status === 409) {
    orderConflicts.add(1);
  }
}
