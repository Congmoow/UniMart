import { Request, Response, NextFunction } from 'express';
import { authenticate, optionalAuthenticate } from '../auth.middleware';
import { verifyToken } from '../../utils/jwt.util';
import { UnauthorizedException } from '../../utils/error.util';
import {
  clearTokenRevocationState,
  revokeAccessToken,
} from '../../utils/token-revocation.util';

// Mock JWT util
jest.mock('../../utils/jwt.util');

describe('Auth Middleware', () => {
  let mockRequest: Partial<Request>;
  let mockResponse: Partial<Response>;
  let mockNext: NextFunction;

  beforeEach(() => {
    mockRequest = {
      headers: {},
    };
    mockResponse = {};
    mockNext = jest.fn();
    clearTokenRevocationState();
    jest.clearAllMocks();
  });

  describe('authenticate', () => {
    it('should authenticate valid token', async () => {
      const mockPayload = {
        id: 1,
        studentId: '20230001',
        phone: '13800138000',
        role: 'USER',
      };

      mockRequest.headers = {
        authorization: 'Bearer valid-token',
      };

      (verifyToken as jest.Mock).mockReturnValue(mockPayload);

      await authenticate(mockRequest as Request, mockResponse as Response, mockNext);

      expect(verifyToken).toHaveBeenCalledWith('valid-token');
      expect(mockRequest.user).toEqual(mockPayload);
      expect(mockNext).toHaveBeenCalledWith();
    });

    it('should reject a revoked access token', async () => {
      const exp = Math.floor(Date.now() / 1000) + 900;
      await revokeAccessToken({ jti: 'revoked-jti', exp });

      mockRequest.headers = {
        authorization: 'Bearer valid-token',
      };
      (verifyToken as jest.Mock).mockReturnValue({
        id: 1,
        studentId: '20230001',
        role: 'USER',
        jti: 'revoked-jti',
        exp,
      });

      await authenticate(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockRequest.user).toBeUndefined();
      expect(mockNext).toHaveBeenCalledWith(expect.any(UnauthorizedException));
      const error = (mockNext as jest.Mock).mock.calls[0][0];
      expect(error.message).toContain('认证令牌已失效');
    });

    it('should reject request without authorization header', async () => {
      mockRequest.headers = {};

      await authenticate(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.any(UnauthorizedException));
      const error = (mockNext as jest.Mock).mock.calls[0][0];
      expect(error.message).toContain('未提供认证令牌');
    });

    it('should reject malformed authorization header', async () => {
      mockRequest.headers = {
        authorization: 'InvalidFormat',
      };

      await authenticate(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.any(UnauthorizedException));
      const error = (mockNext as jest.Mock).mock.calls[0][0];
      expect(error.message).toContain('认证令牌格式错误');
    });

    it('should reject invalid token', async () => {
      mockRequest.headers = {
        authorization: 'Bearer invalid-token',
      };

      (verifyToken as jest.Mock).mockImplementation(() => {
        throw new Error('Invalid token');
      });

      await authenticate(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.any(UnauthorizedException));
      const error = (mockNext as jest.Mock).mock.calls[0][0];
      expect(error.message).toContain('认证令牌无效或已过期');
    });

    it('should reject token without Bearer prefix', async () => {
      mockRequest.headers = {
        authorization: 'token-without-bearer',
      };

      await authenticate(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.any(UnauthorizedException));
    });
  });

  describe('optionalAuthenticate', () => {
    it('should authenticate valid token', async () => {
      const mockPayload = {
        id: 1,
        studentId: '20230001',
        phone: '13800138000',
        role: 'USER',
      };

      mockRequest.headers = {
        authorization: 'Bearer valid-token',
      };

      (verifyToken as jest.Mock).mockReturnValue(mockPayload);

      await optionalAuthenticate(mockRequest as Request, mockResponse as Response, mockNext);

      expect(verifyToken).toHaveBeenCalledWith('valid-token');
      expect(mockRequest.user).toEqual(mockPayload);
      expect(mockNext).toHaveBeenCalledWith();
    });

    it('should skip a revoked token and continue as anonymous', async () => {
      const exp = Math.floor(Date.now() / 1000) + 900;
      await revokeAccessToken({ jti: 'revoked-jti', exp });

      mockRequest.headers = {
        authorization: 'Bearer valid-token',
      };
      (verifyToken as jest.Mock).mockReturnValue({
        id: 1,
        studentId: '20230001',
        role: 'USER',
        jti: 'revoked-jti',
        exp,
      });

      await optionalAuthenticate(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockRequest.user).toBeUndefined();
      expect(mockNext).toHaveBeenCalledWith();
    });

    it('should continue without token', async () => {
      mockRequest.headers = {};

      await optionalAuthenticate(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockRequest.user).toBeUndefined();
      expect(mockNext).toHaveBeenCalledWith();
    });

    it('should continue with invalid token', async () => {
      mockRequest.headers = {
        authorization: 'Bearer invalid-token',
      };

      (verifyToken as jest.Mock).mockImplementation(() => {
        throw new Error('Invalid token');
      });

      await optionalAuthenticate(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockRequest.user).toBeUndefined();
      expect(mockNext).toHaveBeenCalledWith();
    });

    it('should continue with malformed authorization header', async () => {
      mockRequest.headers = {
        authorization: 'InvalidFormat',
      };

      await optionalAuthenticate(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockRequest.user).toBeUndefined();
      expect(mockNext).toHaveBeenCalledWith();
    });
  });
});
