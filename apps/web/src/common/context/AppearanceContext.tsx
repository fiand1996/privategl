import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "../../context/AuthContext";
import { api } from "../lib/api-client";
import {
  AccentPreset,
  applyAppearance,
  DEFAULT_APPEARANCE,
  migrateDefaultAppearance,
  ThemeMode,
  UiDensity,
} from "../lib/appearance";
import type { AppearanceSettings } from "../lib/appearance";

export { AccentPreset, ThemeMode, UiDensity };
export type { AppearanceSettings };

const STORAGE_KEY = "privatedl_appearance";
const OWNER_STORAGE_KEY = "privatedl_appearance_owner";

interface AppearanceContextValue {
  settings: AppearanceSettings;
  setTheme: (theme: ThemeMode) => void;
  setAccent: (accent: AccentPreset) => void;
  setCustomAccent: (color: string) => void;
  setDensity: (density: UiDensity) => void;
  resetAppearance: () => void;
}

const AppearanceContext = createContext<AppearanceContextValue | undefined>(undefined);

function isOneOf<T extends string>(
  value: unknown,
  values: readonly T[],
): value is T {
  return typeof value === "string" && values.includes(value as T);
}

function sanitizeAppearance(raw: unknown): AppearanceSettings {
  if (typeof raw !== "object" || raw === null) {
    return DEFAULT_APPEARANCE;
  }

  const value = raw as Record<string, unknown>;
  const theme = isOneOf(value.theme, Object.values(ThemeMode))
    ? value.theme
    : DEFAULT_APPEARANCE.theme;
  const accent = isOneOf(value.accent, Object.values(AccentPreset))
    ? value.accent
    : DEFAULT_APPEARANCE.accent;
  const density = isOneOf(value.density, Object.values(UiDensity))
    ? value.density
    : DEFAULT_APPEARANCE.density;
  const customAccent =
    typeof value.customAccent === "string" &&
    /^#[\da-fA-F]{6}$/.test(value.customAccent)
      ? value.customAccent
      : DEFAULT_APPEARANCE.customAccent;

  return migrateDefaultAppearance({ theme, accent, customAccent, density });
}

function readAppearance(): AppearanceSettings {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return DEFAULT_APPEARANCE;

  try {
    const parsed: unknown = JSON.parse(saved);
    return sanitizeAppearance(parsed);
  } catch (error) {
    console.warn("[Appearance] Saved settings were invalid; using defaults.", error);
    return DEFAULT_APPEARANCE;
  }
}

export const AppearanceProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, token, updateCurrentUser } = useAuth();
  const [settings, setSettings] = useState<AppearanceSettings>(readAppearance);
  const syncedUserIdRef = useRef<string | null>(null);
  const persistTimerRef = useRef<number | null>(null);

  const schedulePersist = useCallback(
    (next: AppearanceSettings) => {
      if (!user || !token) return;
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
      }
      persistTimerRef.current = window.setTimeout(() => {
        persistTimerRef.current = null;
        void api.auth
          .updateProfile({ appearance: next })
          .then((updatedUser) => {
            updateCurrentUser(updatedUser);
          })
          .catch(() => {
            // Non-blocking fallback: local cache remains applied
          });
      }, 250);
    },
    [user, token, updateCurrentUser],
  );

  useEffect(() => {
    return () => {
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
      }
    };
  }, []);

  // Hydrate appearance from authenticated user DB record (cross-device sync)
  useEffect(() => {
    if (!user || !token) {
      syncedUserIdRef.current = null;
      return;
    }
    if (syncedUserIdRef.current === user.id) {
      return;
    }
    syncedUserIdRef.current = user.id;

    const previousOwner = localStorage.getItem(OWNER_STORAGE_KEY);
    localStorage.setItem(OWNER_STORAGE_KEY, user.id);

    if (user.appearance) {
      const normalized = sanitizeAppearance(user.appearance);
      setSettings(normalized);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    } else if (!previousOwner || previousOwner === user.id) {
      schedulePersist(settings);
    } else {
      // Different user on shared browser with no DB preference yet: use clean defaults
      setSettings(DEFAULT_APPEARANCE);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_APPEARANCE));
    }
  }, [user, token, settings, schedulePersist]);

  useLayoutEffect(() => {
    applyAppearance(settings);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));

    if (settings.theme !== ThemeMode.SYSTEM || !window.matchMedia) {
      return;
    }

    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyAppearance(settings);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [settings]);

  const updateAndPersist = useCallback(
    (updater: (current: AppearanceSettings) => AppearanceSettings) => {
      setSettings((current) => {
        const next = updater(current);
        schedulePersist(next);
        return next;
      });
    },
    [schedulePersist],
  );

  const value = useMemo<AppearanceContextValue>(
    () => ({
      settings,
      setTheme: (theme) => updateAndPersist((current) => ({ ...current, theme })),
      setAccent: (accent) => updateAndPersist((current) => ({ ...current, accent })),
      setCustomAccent: (customAccent) =>
        updateAndPersist((current) => ({
          ...current,
          accent: AccentPreset.CUSTOM,
          customAccent,
        })),
      setDensity: (density) => updateAndPersist((current) => ({ ...current, density })),
      resetAppearance: () => updateAndPersist(() => DEFAULT_APPEARANCE),
    }),
    [settings, updateAndPersist],
  );

  return (
    <AppearanceContext.Provider value={value}>
      {children}
    </AppearanceContext.Provider>
  );
};

export function useAppearance() {
  const context = useContext(AppearanceContext);
  if (!context) {
    throw new Error("useAppearance must be used within AppearanceProvider.");
  }
  return context;
}
