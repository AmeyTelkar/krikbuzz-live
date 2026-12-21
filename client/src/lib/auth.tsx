import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { PublicUser } from '@krikbuzz/shared';
import { apiRequest } from './api';

const TOKEN_KEY = 'krikbuzz-token';
const USER_KEY = 'krikbuzz-user';

interface AuthContextValue {
  token: string | null;
  user: PublicUser | null;
  isAuthenticated: boolean;
  authModalOpen: boolean;
  authMode: 'login' | 'signup';
  openAuth: (mode?: 'login' | 'signup', onSuccess?: () => void) => void;
  closeAuth: () => void;
  setSession: (token: string, user: PublicUser) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  });
  const [user, setUser] = useState<PublicUser | null>(() => {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? (JSON.parse(raw) as PublicUser) : null;
    } catch {
      return null;
    }
  });
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [pendingCallback, setPendingCallback] = useState<(() => void) | null>(null);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const setSession = useCallback(
    (nextToken: string, nextUser: PublicUser) => {
      setToken(nextToken);
      setUser(nextUser);
      try {
        localStorage.setItem(TOKEN_KEY, nextToken);
        localStorage.setItem(USER_KEY, JSON.stringify(nextUser));
      } catch {
        // ignore storage errors
      }
      setAuthModalOpen(false);
      if (pendingCallback) {
        const cb = pendingCallback;
        setPendingCallback(null);
        cb();
      }
    },
    [pendingCallback],
  );

  // Verify persisted token on mount
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    apiRequest<{ user: PublicUser }>('/api/auth/me', { token })
      .then((res) => {
        if (!cancelled) {
          setUser(res.user);
          try {
            localStorage.setItem(USER_KEY, JSON.stringify(res.user));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {
        if (!cancelled) logout();
      });
    return () => {
      cancelled = true;
    };
  }, [token, logout]);

  const openAuth = useCallback((mode: 'login' | 'signup' = 'login', onSuccess?: () => void) => {
    setAuthMode(mode);
    setPendingCallback(() => onSuccess ?? null);
    setAuthModalOpen(true);
  }, []);

  const closeAuth = useCallback(() => {
    setAuthModalOpen(false);
    setPendingCallback(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        isAuthenticated: Boolean(token && user),
        authModalOpen,
        authMode,
        openAuth,
        closeAuth,
        setSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
