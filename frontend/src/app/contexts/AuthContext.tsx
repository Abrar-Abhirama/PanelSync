'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { api } from '../lib/api';
import { guestProgress, clearGuest } from '../lib/guest';

interface User {
  id: number;
  username: string;
  role: string;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (token: string, user: User) => Promise<void>;
  logout: () => void;
  isLoading: boolean;
  isLoginModalOpen: boolean;
  openLoginModal: () => void;
  closeLoginModal: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  const logout = useCallback(() => {
    localStorage.removeItem('auth_token');
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    const stored = localStorage.getItem('auth_token');
    // localStorage only exists after mount, so this one synchronous update is intended.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!stored) return setIsLoading(false);
    setToken(stored);
    api<User>('/auth/me', { token: stored })
      .then(setUser)
      .catch(err => { if (err.status === 401) logout(); }) // keep the session on network errors
      .finally(() => setIsLoading(false));
  }, [logout]);

  const login = async (newToken: string, newUser: User) => {
    localStorage.setItem('auth_token', newToken);
    setToken(newToken);
    setUser(newUser);
    // Carry over what this browser read before logging in.
    const items = guestProgress().map(e => ({ chapterId: e.chapterId, pageNumber: e.pageNumber, readAt: e.readAt }));
    if (items.length) {
      await api('/user/import', { method: 'POST', body: { items }, token: newToken }).then(clearGuest).catch(() => {});
    }
  };

  return (
    <AuthContext.Provider value={{
      user, token, login, logout, isLoading, isLoginModalOpen,
      openLoginModal: () => setIsLoginModalOpen(true),
      closeLoginModal: () => setIsLoginModalOpen(false),
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
