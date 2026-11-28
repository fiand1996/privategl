import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { UserRole, UserStatus, type AuthUser } from "@repo/contracts";
import {
  api,
  ApiError,
  getStoredToken,
  setStoredToken,
  getStoredUser,
  setStoredUser,
} from "../common/lib/api-client";

interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string) => Promise<void>;
  updateCurrentUser: (user: AuthUser) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface JwtPayloadShape {
  userId?: string;
  username?: string;
  role?: string;
  exp?: number;
}

function parseJwtPayload(token: string): JwtPayloadShape | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(
      atob(base64)
        .split("")
        .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join("")
    );
    return JSON.parse(json) as JwtPayloadShape;
  } catch {
    return null;
  }
}

function isTokenLocallyExpired(token: string): boolean {
  const payload = parseJwtPayload(token);
  if (!payload || typeof payload.exp !== "number") return false;
  return Date.now() >= payload.exp * 1000;
}

function getInitialUser(storedToken: string | null): AuthUser | null {
  if (!storedToken || isTokenLocallyExpired(storedToken)) {
    return null;
  }

  const cachedUser = getStoredUser();
  if (cachedUser) {
    return cachedUser;
  }

  // Fallback for pre-existing tokens that don't yet have cached user JSON
  const payload = parseJwtPayload(storedToken);
  if (payload?.userId && payload?.username) {
    const nowIso = new Date().toISOString();
    return {
      id: payload.userId,
      username: payload.username,
      email: null,
      role: (payload.role as UserRole) || UserRole.USER,
      status: UserStatus.ACTIVE,
      lastLoginAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  return null;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialToken = getStoredToken();
  const initialUser = getInitialUser(initialToken);

  const [user, setUser] = useState<AuthUser | null>(initialUser);
  const [token, setToken] = useState<string | null>(initialUser ? initialToken : null);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(initialToken && !initialUser));

  const logout = useCallback(() => {
    setStoredToken(null);
    setStoredUser(null);
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function checkAuth() {
      const storedToken = getStoredToken();
      if (!storedToken || isTokenLocallyExpired(storedToken)) {
        if (storedToken) logout();
        if (!cancelled) setIsLoading(false);
        return;
      }

      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (cancelled) return;
        try {
          const currentUser = await api.auth.me();
          if (cancelled) return;
          setUser(currentUser);
          setStoredUser(currentUser);
          setIsLoading(false);
          return;
        } catch (err) {
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            console.warn("[Auth] Token explicitly rejected by backend (" + err.status + "). Logging out.");
            if (!cancelled) {
              logout();
              setIsLoading(false);
            }
            return;
          }

          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, attempt * 600));
            continue;
          }

          // Transient network failure / 502 / backend busy or restarting: keep existing cached session!
          console.warn(
            "[Auth] Could not verify session due to transient error; preserving cached session:",
            err
          );
        }
      }

      if (!cancelled) {
        setIsLoading(false);
      }
    }

    checkAuth();
    return () => {
      cancelled = true;
    };
  }, [logout]);

  const login = async (username: string, password: string) => {
    const res = await api.auth.login({ username, password });
    setStoredToken(res.token);
    setStoredUser(res.user);
    setToken(res.token);
    setUser(res.user);
  };

  const register = async (username: string, password: string) => {
    const res = await api.auth.register({ username, password });
    setStoredToken(res.token);
    setStoredUser(res.user);
    setToken(res.token);
    setUser(res.user);
  };

  const updateCurrentUser = (newUser: AuthUser) => {
    setStoredUser(newUser);
    setUser(newUser);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        login,
        register,
        updateCurrentUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
