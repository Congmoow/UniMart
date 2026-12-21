import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const searchLatency = new Trend('search_latency_ms');
const suggestLatency = new Trend('suggest_latency_ms');

export const options = {
  vus: Number(__ENV.VUS || 5),
  duration: __ENV.DURATION || '15s',
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<800'],
    search_latency_ms: ['p(95)<400'],
    suggest_latency_ms: ['p(95)<300'],
  },
};

const base = __ENV.BASE_URL || 'http://localhost/api';

export default function () {
  const list = http.get(`${base}/products?page=0&size=20`);
  check(list, { 'product list 200': (r) => r.status === 200 });

  const search = http.get(
    `${base}/products?keyword=${encodeURIComponent('自行车')}&page=0&size=20`,
  );
  searchLatency.add(search.timings.duration);
  check(search, { 'search 200': (r) => r.status === 200 });

  const suggest = http.get(`${base}/products/suggestions?q=${encodeURIComponent('自')}&limit=8`);
  suggestLatency.add(suggest.timings.duration);
  check(suggest, { 'suggestions 200': (r) => r.status === 200 });

  const categories = http.get(`${base}/categories`);
  check(categories, { 'categories 200': (r) => r.status === 200 });

  sleep(1);
}
