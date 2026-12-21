import { Router } from 'express';
import { loginSchema, registerSchema, resetPasswordSchema } from '@unimart/shared';
import { AuthController } from '../controllers/auth.controller';
import { authenticate, optionalAuthenticate } from '../middlewares/auth.middleware';
import {
  createRateLimiter,
  readPositiveInt,
} from '../middlewares/rate-limit.middleware';
import { validateBody } from '../middlewares/validation.middleware';

const router = Router();
const authController = new AuthController();

const isTestEnv = process.env.NODE_ENV === 'test';
const authRateLimitWindowMs = readPositiveInt(
  process.env.AUTH_RATE_LIMIT_WINDOW_MS,
  15 * 60 * 1000,
);
const defaultAuthMax = isTestEnv ? 1000 : 20;
const authRateLimitMax = readPositiveInt(
  process.env.AUTH_RATE_LIMIT_MAX_REQUESTS,
  defaultAuthMax,
);
const loginRateLimitMax = readPositiveInt(
  process.env.AUTH_LOGIN_RATE_LIMIT_MAX_REQUESTS,
  isTestEnv ? 1000 : 10,
);

const loginRateLimiter = createRateLimiter({
  name: 'auth-login',
  windowMs: authRateLimitWindowMs,
  max: loginRateLimitMax,
});
const registerRateLimiter = createRateLimiter({
  name: 'auth-register',
  windowMs: authRateLimitWindowMs,
  max: authRateLimitMax,
});
const refreshRateLimiter = createRateLimiter({
  name: 'auth-refresh',
  windowMs: authRateLimitWindowMs,
  max: authRateLimitMax * 3,
});
const resetPasswordRateLimiter = createRateLimiter({
  name: 'auth-reset-password',
  windowMs: authRateLimitWindowMs,
  max: authRateLimitMax,
});

router.post('/register', registerRateLimiter, validateBody(registerSchema), authController.register);
router.post('/login', loginRateLimiter, validateBody(loginSchema), authController.login);
router.post('/refresh', refreshRateLimiter, authController.refresh);
router.post('/logout', optionalAuthenticate, authController.logout);
router.get('/me', authenticate, authController.getCurrentUser);
router.post(
  '/reset-password',
  resetPasswordRateLimiter,
  authenticate,
  validateBody(resetPasswordSchema),
  authController.resetPassword,
);

export default router;
