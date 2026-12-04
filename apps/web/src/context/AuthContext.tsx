import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { AuthUser, LoginResult } from "@repo/contracts";
import {
  api,
  ApiError,
  getStoredToken,
  getStoredUser,
  setAuthListeners,
  setStoredToken,
  setStoredUser,
} from "../common/lib/api-client";

interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<LoginResult>;
  verifyTwoFactor: (challengeToken: string, code: string) => Promise<void>;
  register: (username: string, password: string) => Promise<void>;
  refreshSession: () => Promise<boolean>;
  updateCurrentUser: (user: AuthUser) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface JwtPayloadShape {
  exp?: number;
}

function parseJwtExpMs(token: string): number | null {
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
    const parsed = JSON.parse(json) as JwtPayloadShape;
    return typeof parsed.exp === "number" ? parsed.exp * 1000 : null;
  } catch {
    return null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const initialUser = getStoredUser();
  const initialToken = getStoredToken();

  const [user, setUser] = useState<AuthUser | null>(initialUser);
  const [token, setToken] = useState<string | null>(initialToken);
  // On page reload, access token is not in localStorage; wait for /auth/refresh cookie exchange
  const [isLoading, setIsLoading] = useState<boolean>(!initialToken);

  const clearLocalAuth = useCallback(() => {
    setStoredToken(null);
    setStoredUser(null);
    setToken(null);
    setUser(null);
  }, []);

  const logout = useCallback(() => {
    void api.auth.logout().catch(() => {});
    clearLocalAuth();
  }, [clearLocalAuth]);

  const applyAuthenticatedSession = useCallback(
    (nextToken: string, nextUser: AuthUser) => {
      setStoredToken(nextToken);
      setStoredUser(nextUser);
      setToken(nextToken);
      setUser(nextUser);
    },
    []
  );

  const refreshSession = useCallback(async (): Promise<boolean> => {
    try {
      const res = await api.auth.refresh();
      applyAuthenticatedSession(res.token, res.user);
      return true;
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.status === 401 || err.status === 403)
      ) {
        clearLocalAuth();
      }
      return false;
    }
  }, [applyAuthenticatedSession, clearLocalAuth]);

  useEffect(() => {
    setAuthListeners({
      onTokenChange: (nextToken, nextUser) => {
        setToken(nextToken);
        if (nextUser) setUser(nextUser);
      },
      onAuthExpired: () => {
        clearLocalAuth();
      },
    });
    return () => setAuthListeners({});
  }, [clearLocalAuth]);

  useEffect(() => {
    let cancelled = false;

    async function bootstrapSession() {
      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (cancelled) return;
        try {
          const res = await api.auth.refresh();
          if (cancelled) return;
          applyAuthenticatedSession(res.token, res.user);
          setIsLoading(false);
          return;
        } catch (err) {
          if (
            err instanceof ApiError &&
            (err.status === 401 || err.status === 403)
          ) {
            if (!cancelled) {
              clearLocalAuth();
              setIsLoading(false);
            }
            return;
          }

          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, attempt * 600));
            continue;
          }

          // Transient network / 502 while backend restarts: preserve cached user display state
          console.warn(
            "[Auth] Could not refresh session due to transient error; preserving cached state:",
            err
          );
        }
      }

      if (!cancelled) {
        setIsLoading(false);
      }
    }

    void bootstrapSession();
    return () => {
      cancelled = true;
    };
  }, [applyAuthenticatedSession, clearLocalAuth]);

  // Proactive background refresh before 15m access token expires (keeps <img>/<video>/SSE valid)
  useEffect(() => {
    if (!user) return;

    const timer = window.setInterval(() => {
      void refreshSession();
    }, 10 * 60 * 1000);

    const handleFocus = () => {
      const current = getStoredToken();
      if (!current) {
        void refreshSession();
        return;
      }
      const expMs = parseJwtExpMs(current);
      if (expMs !== null && expMs - Date.now() < 3 * 60 * 1000) {
        void refreshSession();
      }
    };

    window.addEventListener("focus", handleFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", handleFocus);
    };
  }, [user, refreshSession]);

  const login = async (username: string, password: string): Promise<LoginResult> => {
    const res = await api.auth.login({ username, password });
    if (!res.requiresTwoFactor) {
      applyAuthenticatedSession(res.token, res.user);
    }
    return res;
  };

  const verifyTwoFactor = async (challengeToken: string, code: string) => {
    const res = await api.auth.verifyTwoFactor(challengeToken, code);
    applyAuthenticatedSession(res.token, res.user);
  };

  const register = async (username: string, password: string) => {
    const res = await api.auth.register({ username, password });
    applyAuthenticatedSession(res.token, res.user);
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
        verifyTwoFactor,
        register,
        refreshSession,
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
