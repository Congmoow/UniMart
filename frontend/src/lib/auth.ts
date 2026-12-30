import { useSyncExternalStore } from 'react';
import type { AccessTokenResponse, ApiResponse, User } from '@unimart/shared';
import request, { configureHttpClientAuth } from './http';
import { clearPrivateQueryCache } from './queryClient';

export const AUTH_CHANGE_EVENT = 'auth:changed';

const AUTH_ME_ENDPOINT = '/auth/me';
const AUTH_REFRESH_ENDPOINT = '/auth/refresh';
const AUTH_LOGOUT_ENDPOINT = '/auth/logout';
const TOKEN_STORAGE_KEY = 'token';
type SessionListener = () => void;

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface AuthSessionState {
  status: AuthStatus;
  user: User | null;
}

const sessionListeners = new Set<SessionListener>();

let accessToken: string | null = null;
let restoreSessionPromise: Promise<User | null> | null = null;
let authMutationVersion = 0;
let authSessionState: AuthSessionState =
  typeof window === 'undefined'
    ? { status: 'unauthenticated', user: null }
    : { status: 'loading', user: null };

function emitSessionChange(): void {
  sessionListeners.forEach((listener) => listener());
}

function setSessionState(nextState: AuthSessionState): void {
  authSessionState = nextState;
  emitSessionChange();
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getAuthMutationVersion(): number {
  return authMutationVersion;
}

function clearLegacyStoredAuthData(): void {
  if (typeof window === 'undefined') {
    return;
  }

  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem('user');
}

function setAccessToken(token: string | null): void {
  accessToken = token;
  if (!token) {
    clearLegacyStoredAuthData();
    return;
  }

  if (typeof window !== 'undefined') {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function refreshAccessToken(expectedVersion = authMutationVersion): Promise<string | null> {
  try {
    const payload = await request.post<ApiResponse<AccessTokenResponse>>(
      AUTH_REFRESH_ENDPOINT,
      undefined,
      {
        skipAuthFailureHandler: true,
        skipAuthRefresh: true,
        skipAuthToken: true,
      },
    );

    if (expectedVersion !== authMutationVersion) {
      return getAccessToken();
    }

    if (!payload.success || !payload.data?.token) {
      setAccessToken(null);
      return null;
    }

    setAccessToken(payload.data.token);
    return payload.data.token;
  } catch {
    if (expectedVersion !== authMutationVersion) {
      return getAccessToken();
    }
    setAccessToken(null);
    return null;
  }
}

async function fetchCurrentSessionUser(): Promise<User | null> {
  const payload = await request.get<ApiResponse<User>>(AUTH_ME_ENDPOINT, {
    skipAuthFailureHandler: true,
  });
  if (!payload.success || !payload.data) {
    return null;
  }

  return payload.data;
}

export function dispatchAuthChanged(reason: string): void {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(
    new CustomEvent(AUTH_CHANGE_EVENT, {
      detail: { reason },
    }),
  );
}

export function subscribeAuthSession(listener: SessionListener): () => void {
  sessionListeners.add(listener);

  return () => {
    sessionListeners.delete(listener);
  };
}

export function getAuthSessionState(): AuthSessionState {
  return authSessionState;
}

export function useAuthSession(): AuthSessionState {
  return useSyncExternalStore(subscribeAuthSession, getAuthSessionState, getAuthSessionState);
}

export async function restoreAuthSession(): Promise<User | null> {
  if (restoreSessionPromise) {
    return restoreSessionPromise;
  }

  const restoreVersion = authMutationVersion;
  setSessionState({ status: 'loading', user: null });

  restoreSessionPromise = (async () => {
    if (!getAccessToken()) {
      const refreshedAccessToken = await refreshAccessToken(restoreVersion);
      if (restoreVersion !== authMutationVersion) {
        return getAuthSessionState().user;
      }
      if (!refreshedAccessToken) {
        clearAuthState('invalid-session');
        return null;
      }
    }

    const user = await fetchCurrentSessionUser().catch(() => null);
    if (restoreVersion !== authMutationVersion) {
      return getAuthSessionState().user;
    }
    if (!user) {
      clearAuthState('invalid-session');
      return null;
    }

    setSessionState({ status: 'authenticated', user });
    return user;
  })().finally(() => {
    restoreSessionPromise = null;
  });

  return restoreSessionPromise;
}

export function clearAuthState(reason = 'logout'): void {
  authMutationVersion += 1;
  clearPrivateQueryCache();
  setAccessToken(null);
  setSessionState({ status: 'unauthenticated', user: null });
  dispatchAuthChanged(reason);
}

export function setAuthSession(token: string, user: User): void {
  authMutationVersion += 1;
  clearPrivateQueryCache();
  setAccessToken(token);
  setSessionState({
    status: 'authenticated',
    user,
  });
  dispatchAuthChanged('login');
}

export function updateAuthSessionUser(user: User): void {
  if (!getAccessToken()) {
    return;
  }

  setSessionState({
    status: 'authenticated',
    user,
  });
}

export function getCurrentUser(): (User & { token: string }) | null {
  const token = getAccessToken();
  const { user } = authSessionState;

  if (!token || !user) {
    return null;
  }

  return {
    ...user,
    token,
  };
}

export function isAdmin(): boolean {
  return authSessionState.status === 'authenticated' && authSessionState.user?.role === 'ADMIN';
}

export function isAuthenticated(): boolean {
  return authSessionState.status === 'authenticated';
}

export async function logout(): Promise<void> {
  try {
    // 携带 Authorization 头，让后端可以把当前 access token 加入黑名单立即吊销
    await request.post(AUTH_LOGOUT_ENDPOINT, undefined, {
      skipAuthFailureHandler: true,
      skipAuthRefresh: true,
    });
  } finally {
    clearAuthState('logout');
  }
}

configureHttpClientAuth({
  getAccessToken,
  getAuthVersion: getAuthMutationVersion,
  refreshAccessToken,
  onUnauthorized: () => {
    clearAuthState('unauthorized');
  },
});
