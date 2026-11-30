import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthProvider as AuthProviderContract } from '@/auth/AuthProvider';
import { getAuthProvider } from '@/services/authService';
import type { AuthResult, LoginPayload, RegisterPayload, SessionUser } from '@/types/auth';

interface AuthContextValue {
  user: SessionUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  provider: AuthProviderContract;
  login: (payload: LoginPayload) => Promise<AuthResult<SessionUser>>;
  register: (payload: RegisterPayload) => Promise<AuthResult<SessionUser>>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const ACTIVITY_EVENTS = ['click', 'keydown', 'pointermove', 'scroll'] as const;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const provider = useMemo(() => getAuthProvider(), []);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    provider.getCurrentUser().then((u) => {
      if (!cancelled) {
        setUser(u);
        setIsLoading(false);
      }
    });
    const unsub = provider.onAuthChange((u) => {
      if (!cancelled) setUser(u);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [provider]);

  // Keep the 8-hour session alive while the user is active, and expire it when they are not.
  useEffect(() => {
    if (!user) return;
    let lastTouch = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastTouch < 60_000) return;
      lastTouch = now;
      void provider.touchSession();
    };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const timer = window.setInterval(async () => {
      const current = await provider.getCurrentUser();
      if (!current) setUser(null);
    }, 60_000);
    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
      window.clearInterval(timer);
    };
  }, [user, provider]);

  const login = useCallback(
    async (payload: LoginPayload) => {
      const result = await provider.signIn(payload);
      if (result.success && result.data) setUser(result.data);
      return result;
    },
    [provider]
  );

  const register = useCallback((payload: RegisterPayload) => provider.register(payload), [provider]);

  const logout = useCallback(async () => {
    await provider.signOut();
    setUser(null);
  }, [provider]);

  return (
    <AuthContext.Provider
      value={{ user, isAuthenticated: Boolean(user), isLoading, provider, login, register, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
