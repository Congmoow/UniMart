import express from 'express';
import request from 'supertest';

const mockAuthControllerHandlers = {
  register: jest.fn((req, res) => res.json({ success: true })),
  login: jest.fn((req, res) => res.json({ success: true })),
  refresh: jest.fn((req, res) => res.json({ success: true })),
  logout: jest.fn((req, res) => res.json({ success: true })),
  getCurrentUser: jest.fn((req, res) => res.json({ success: true })),
  resetPassword: jest.fn((req, res) => res.json({ success: true })),
};

jest.mock('../../controllers/auth.controller', () => ({
  AuthController: jest.fn().mockImplementation(() => mockAuthControllerHandlers),
}));

describe('auth route rate limiting', () => {
  const originalEnv = {
    windowMs: process.env.AUTH_RATE_LIMIT_WINDOW_MS,
    max: process.env.AUTH_RATE_LIMIT_MAX_REQUESTS,
    loginMax: process.env.AUTH_LOGIN_RATE_LIMIT_MAX_REQUESTS,
  };

  afterEach(() => {
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    };

    restore('AUTH_RATE_LIMIT_WINDOW_MS', originalEnv.windowMs);
    restore('AUTH_RATE_LIMIT_MAX_REQUESTS', originalEnv.max);
    restore('AUTH_LOGIN_RATE_LIMIT_MAX_REQUESTS', originalEnv.loginMax);
    jest.clearAllMocks();
    jest.resetModules();
  });

  it('rejects login attempts beyond the configured limit with 429 and rate-limit headers', async () => {
    process.env.AUTH_RATE_LIMIT_WINDOW_MS = '60000';
    process.env.AUTH_RATE_LIMIT_MAX_REQUESTS = '5';
    process.env.AUTH_LOGIN_RATE_LIMIT_MAX_REQUESTS = '2';

    jest.resetModules();
    const authRoutes = require('../auth.routes').default as express.Router;
    const { errorHandler } = require('../../middlewares/error.middleware');

    const app = express();
    app.use(express.json());
    app.use('/auth', authRoutes);
    app.use(errorHandler);

    const credentials = { studentId: '20240001', password: 'password123' };

    const first = await request(app).post('/auth/login').send(credentials);
    const second = await request(app).post('/auth/login').send(credentials);
    const third = await request(app).post('/auth/login').send(credentials);

    expect(first.status).toBe(200);
    expect(first.headers['ratelimit-limit']).toBe('2');
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    expect(third.headers['ratelimit-remaining']).toBe('0');
    expect(third.headers['retry-after']).toBeDefined();
    expect(third.body).toEqual(
      expect.objectContaining({
        success: false,
        message: '请求过于频繁，请稍后再试',
        statusCode: 429,
      }),
    );
    expect(mockAuthControllerHandlers.login).toHaveBeenCalledTimes(2);
  });

  it('counts invalid login payloads against the same per-IP limit before validation', async () => {
    process.env.AUTH_RATE_LIMIT_WINDOW_MS = '60000';
    process.env.AUTH_RATE_LIMIT_MAX_REQUESTS = '5';
    process.env.AUTH_LOGIN_RATE_LIMIT_MAX_REQUESTS = '1';

    jest.resetModules();
    const authRoutes = require('../auth.routes').default as express.Router;
    const { errorHandler } = require('../../middlewares/error.middleware');

    const app = express();
    app.use(express.json());
    app.use('/auth', authRoutes);
    app.use(errorHandler);

    const invalid = await request(app)
      .post('/auth/login')
      .send({ studentId: '', password: '' });
    const second = await request(app)
      .post('/auth/login')
      .send({ studentId: '20240001', password: 'password123' });

    expect(invalid.status).toBe(400);
    expect(second.status).toBe(429);
    expect(mockAuthControllerHandlers.login).not.toHaveBeenCalled();
  });
});
