import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../utils/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');

  const refreshSession = useCallback(async () => {
    const token = localStorage.getItem('auth_token');
    if (!token) {
      localStorage.removeItem('auth_user');
      setUser(null);
      setSessionError('');
      setLoading(false);
      return false;
    }

    setLoading(true);
    setSessionError('');
    try {
      const response = await apiFetch('/api/auth/me', { method: 'GET' });
      if (!response?.user?.user_id || !response?.user?.brand_id) {
        throw new Error('The server returned an invalid session response');
      }
      localStorage.setItem('auth_user', JSON.stringify(response.user));
      setUser(response.user);
      return true;
    } catch (error) {
      setUser(null);
      if (localStorage.getItem('auth_token')) {
        setSessionError(error.message || 'Unable to verify your session. Please retry.');
      }
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const persistSession = (response) => {
    if (!response?.token || !response?.user) {
      throw new Error('The server returned an invalid sign-in response');
    }
    localStorage.setItem('auth_token', response.token);
    localStorage.setItem('auth_user', JSON.stringify(response.user));
    setSessionError('');
    setUser(response.user);
  };

  const login = async (email, password) => {
    const response = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    persistSession(response);
    return response;
  };

  const register = async (name, email, password) => {
    const response = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    });
    persistSession(response);
    return response;
  };

  const updateUser = (updates) => {
    const safeUpdates = { ...updates };
    for (const key of ['id', 'user_id', 'brand_id', 'role', 'email']) {
      delete safeUpdates[key];
    }
    setUser((current) => {
      if (!current) return current;
      const next = { ...current, ...safeUpdates };
      localStorage.setItem('auth_user', JSON.stringify(next));
      return next;
    });
  };

  const logout = () => {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('auth_user');
    setSessionError('');
    setUser(null);
    setLoading(false);
    window.location.hash = '#/login';
  };

  return (
    <AuthContext.Provider value={{ user, login, register, logout, updateUser, loading, sessionError, refreshSession }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
