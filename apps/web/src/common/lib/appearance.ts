export enum ThemeMode {
  DARK = "dark",
  LIGHT = "light",
  SYSTEM = "system",
}

export enum AccentPreset {
  BLUE = "blue",
  CYAN = "cyan",
  EMERALD = "emerald",
  INDIGO = "indigo",
  VIOLET = "violet",
  AMBER = "amber",
  ROSE = "rose",
  SAGE = "sage",
  MONOCHROME = "monochrome",
  CUSTOM = "custom",
}

export enum UiDensity {
  COMFORTABLE = "comfortable",
  COMPACT = "compact",
}

export interface AppearanceSettings {
  theme: ThemeMode;
  accent: AccentPreset;
  customAccent: string;
  density: UiDensity;
}

export const ACCENT_COLOR_PAIRS: Record<
  Exclude<AccentPreset, AccentPreset.CUSTOM>,
  { dark: string; light: string }
> = {
  [AccentPreset.BLUE]: { dark: "#adcbfa", light: "#4250af" },
  [AccentPreset.CYAN]: { dark: "#7dd3fc", light: "#0284c7" },
  [AccentPreset.EMERALD]: { dark: "#86efac", light: "#059669" },
  [AccentPreset.INDIGO]: { dark: "#a5b4fc", light: "#4f46e5" },
  [AccentPreset.VIOLET]: { dark: "#c4b5fd", light: "#7c3aed" },
  [AccentPreset.AMBER]: { dark: "#fcd34d", light: "#d97706" },
  [AccentPreset.ROSE]: { dark: "#fda4af", light: "#e11d48" },
  [AccentPreset.SAGE]: { dark: "#a7d7b8", light: "#3f7a58" },
  [AccentPreset.MONOCHROME]: { dark: "#e4e4e7", light: "#27272a" },
};

export const ACCENT_COLORS: Record<
  Exclude<AccentPreset, AccentPreset.CUSTOM>,
  string
> = {
  [AccentPreset.BLUE]: ACCENT_COLOR_PAIRS[AccentPreset.BLUE].light,
  [AccentPreset.CYAN]: ACCENT_COLOR_PAIRS[AccentPreset.CYAN].light,
  [AccentPreset.EMERALD]: ACCENT_COLOR_PAIRS[AccentPreset.EMERALD].light,
  [AccentPreset.INDIGO]: ACCENT_COLOR_PAIRS[AccentPreset.INDIGO].light,
  [AccentPreset.VIOLET]: ACCENT_COLOR_PAIRS[AccentPreset.VIOLET].light,
  [AccentPreset.AMBER]: ACCENT_COLOR_PAIRS[AccentPreset.AMBER].light,
  [AccentPreset.ROSE]: ACCENT_COLOR_PAIRS[AccentPreset.ROSE].light,
  [AccentPreset.SAGE]: ACCENT_COLOR_PAIRS[AccentPreset.SAGE].light,
  [AccentPreset.MONOCHROME]: ACCENT_COLOR_PAIRS[AccentPreset.MONOCHROME].light,
};

export function resolveEffectiveTheme(theme: ThemeMode): "dark" | "light" {
  if (theme === ThemeMode.LIGHT) return "light";
  if (theme === ThemeMode.DARK) return "dark";
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: light)").matches
  ) {
    return "light";
  }
  return "dark";
}

export function getPresetAccentColor(
  preset: Exclude<AccentPreset, AccentPreset.CUSTOM>,
  theme: ThemeMode,
): string {
  const mode = resolveEffectiveTheme(theme);
  return ACCENT_COLOR_PAIRS[preset][mode];
}

export function getAccentForeground(color: string): string {
  const toLinear = (component: string) => {
    const channel = parseInt(component, 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * toLinear(color.slice(1, 3)) +
    0.7152 * toLinear(color.slice(3, 5)) +
    0.0722 * toLinear(color.slice(5, 7));
  return luminance > 0.5 ? "#0d1b36" : "#ffffff";
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: ThemeMode.DARK,
  accent: AccentPreset.BLUE,
  customAccent: "#4250af",
  density: UiDensity.COMFORTABLE,
};

export function migrateDefaultAppearance(
  settings: AppearanceSettings,
): AppearanceSettings {
  if (
    settings.customAccent === "#3b82f6" ||
    settings.customAccent === "#4a5fc1" ||
    settings.customAccent === "#4e6af0" ||
    settings.accent === AccentPreset.INDIGO ||
    (settings.accent === AccentPreset.MONOCHROME &&
      settings.customAccent.toLowerCase() === "#a3a3a3")
  ) {
    return {
      ...settings,
      accent: AccentPreset.BLUE,
      customAccent: ACCENT_COLOR_PAIRS[AccentPreset.BLUE].light,
    };
  }
  return settings;
}

export function applyAppearance(settings: AppearanceSettings) {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.dataset.density = settings.density;

  // Let tokens.css drive the authentic dual-mode default accent (#adcbfa dark / #4250af light)
  if (settings.accent === AccentPreset.BLUE) {
    root.style.removeProperty("--accent-color");
    root.style.removeProperty("--accent-foreground");
    return;
  }

  const accentColor =
    settings.accent === AccentPreset.CUSTOM
      ? settings.customAccent
      : getPresetAccentColor(settings.accent, settings.theme);
  root.style.setProperty("--accent-color", accentColor);
  root.style.setProperty(
    "--accent-foreground",
    getAccentForeground(accentColor),
  );
}
