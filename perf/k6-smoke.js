import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: Number(__ENV.VUS || 5),
  duration: __ENV.DURATION || '15s',
  thresholds: { http_req_failed: ['rate<0.02'], http_req_duration: ['p(95)<800'] },
};

const base = __ENV.BASE_URL || 'http://localhost/api';

export default function () {
  const list = http.get(`${base}/products?page=0&size=20`);
  check(list, { 'product list 200': (r) => r.status === 200 });
  const categories = http.get(`${base}/categories`);
  check(categories, { 'categories 200': (r) => r.status === 200 });
  sleep(1);
}
