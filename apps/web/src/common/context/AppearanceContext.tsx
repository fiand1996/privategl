import React, {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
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

function readAppearance(): AppearanceSettings {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return DEFAULT_APPEARANCE;

  try {
    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed !== "object" || parsed === null) {
      throw new Error("Appearance settings must be an object.");
    }

    const value = parsed as Record<string, unknown>;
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
  } catch (error) {
    console.warn("[Appearance] Saved settings were invalid; using defaults.", error);
    return DEFAULT_APPEARANCE;
  }
}

export const AppearanceProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [settings, setSettings] = useState<AppearanceSettings>(readAppearance);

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

  const value = useMemo<AppearanceContextValue>(
    () => ({
      settings,
      setTheme: (theme) => setSettings((current) => ({ ...current, theme })),
      setAccent: (accent) => setSettings((current) => ({ ...current, accent })),
      setCustomAccent: (customAccent) =>
        setSettings((current) => ({
          ...current,
          accent: AccentPreset.CUSTOM,
          customAccent,
        })),
      setDensity: (density) => setSettings((current) => ({ ...current, density })),
      resetAppearance: () => setSettings(DEFAULT_APPEARANCE),
    }),
    [settings],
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
