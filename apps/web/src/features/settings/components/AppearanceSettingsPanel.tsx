import { Check, Monitor, Moon, Palette, RotateCcw, Sun } from "lucide-react";
import { Button } from "../../../common/components/ui/Button";
import { Card } from "../../../common/components/ui/Card";
import { Section } from "../../../common/components/ui/Section";
import { AccentPreset, ThemeMode, UiDensity, useAppearance } from "../../../common/context/AppearanceContext";
import {
  ACCENT_COLORS,
  getAccentForeground,
  getPresetAccentColor,
} from "../../../common/lib/appearance";
import { AdminTabHeader } from "../../admin/AdminTabHeader";

const themeOptions = [
  { value: ThemeMode.DARK, label: "Dark", description: "Easy on the eyes", icon: Moon },
  { value: ThemeMode.LIGHT, label: "Light", description: "Bright and clear", icon: Sun },
  { value: ThemeMode.SYSTEM, label: "System", description: "Follow your device", icon: Monitor },
];

const densityOptions = [
  { value: UiDensity.COMFORTABLE, label: "Comfortable", description: "More breathing room" },
  { value: UiDensity.COMPACT, label: "Compact", description: "More content on screen" },
];

export function AppearanceSettingsPanel() {
  const {
    settings,
    setTheme,
    setAccent,
    setCustomAccent,
    setDensity,
    resetAppearance,
  } = useAppearance();

  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-6 sm:pb-8 space-y-6 max-w-6xl mx-auto">
      <AdminTabHeader
        title={
          <>
            <Palette className="h-5 w-5 text-accent" />
            <span>Appearance &amp; Theme</span>
          </>
        }
        description="Customize color theme, accent palette, and workspace density. Synced across your devices."
        actions={
          <Button variant="outline" size="sm" onClick={resetAppearance}>
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Appearance</span>
          </Button>
        }
      />

      <Section
        title="Color theme"
        description="Choose a theme for the entire workspace."
      >
        <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Color theme">
          {themeOptions.map(({ value, label, description, icon: Icon }) => {
            const selected = settings.theme === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setTheme(value)}
                className={`flex min-h-28 items-start gap-3 rounded-2xl border p-4 text-left transition ${
                  selected
                    ? "border-accent bg-accent-subtle shadow-accent-glow"
                    : "border-border-default bg-surface hover:border-border-hover hover:bg-surface-hover"
                }`}
              >
                <span className="rounded-xl border border-border-default bg-muted p-2 text-accent">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-content-primary">{label}</span>
                  <span className="mt-1 block text-xs text-content-muted">{description}</span>
                </span>
                {selected && <Check className="h-4 w-4 shrink-0 text-accent" />}
              </button>
            );
          })}
        </div>
      </Section>

      <Section
        title="Accent color"
        description="Choose a highlight color for active navigation, buttons, and focus states."
      >
        <Card className="space-y-5">
          <div className="flex flex-wrap gap-3" role="radiogroup" aria-label="Accent color presets">
            {(Object.keys(ACCENT_COLORS) as Exclude<AccentPreset, AccentPreset.CUSTOM>[]).map((preset) => {
              const color = getPresetAccentColor(preset, settings.theme);
              const selected = settings.accent === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  role="radio"
                  aria-label={`${preset} accent`}
                  aria-checked={selected}
                  onClick={() => setAccent(preset)}
                  className={`flex h-11 w-11 items-center justify-center rounded-full border-2 transition hover:scale-105 cursor-pointer ${
                    selected ? "border-content-primary" : "border-transparent"
                  }`}
                  style={{ backgroundColor: color }}
                >
                  {selected && (
                    <Check
                      className="h-4 w-4"
                      style={{ color: getAccentForeground(color) }}
                    />
                  )}
                </button>
              );
            })}
            <label
              className={`relative flex h-11 w-11 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 transition ${
                settings.accent === AccentPreset.CUSTOM
                  ? "border-content-primary"
                  : "border-border-hover"
              }`}
              style={{ backgroundColor: settings.customAccent }}
              title="Choose custom accent color"
            >
              <input
                type="color"
                aria-label="Custom accent color"
                value={settings.customAccent}
                onChange={(event) => setCustomAccent(event.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
              {settings.accent === AccentPreset.CUSTOM && (
                <Check
                  className="pointer-events-none h-4 w-4"
                  style={{ color: getAccentForeground(settings.customAccent) }}
                />
              )}
            </label>
            <div className="ml-1 self-center">
              <p className="text-sm font-semibold capitalize text-content-primary">
                {settings.accent === AccentPreset.CUSTOM ? "Custom" : settings.accent}
              </p>
              <p className="font-mono text-xs uppercase text-content-muted">
                {settings.accent === AccentPreset.CUSTOM
                  ? settings.customAccent
                  : getPresetAccentColor(settings.accent, settings.theme)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border-subtle bg-canvas p-4">
            <Button size="sm">
              <Check className="h-3.5 w-3.5" />
              Accent preview
            </Button>
            <span className="rounded-full border border-accent-border bg-accent-subtle px-3 py-1 text-xs font-medium text-accent">
              Selected state
            </span>
            <span className="text-xs text-content-muted">
              Your choice is synced to your account across devices.
            </span>
          </div>
        </Card>
      </Section>

      <Section
        title="Interface density"
        description="Adjust spacing across the app to fit your workflow."
      >
        <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Interface density">
          {densityOptions.map(({ value, label, description }) => {
            const selected = settings.density === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setDensity(value)}
                className={`rounded-2xl border p-4 text-left transition ${
                  selected
                    ? "border-accent bg-accent-subtle"
                    : "border-border-default bg-surface hover:border-border-hover hover:bg-surface-hover"
                }`}
              >
                <span className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-content-primary">{label}</span>
                  {selected && <Check className="h-4 w-4 text-accent" />}
                </span>
                <span className="mt-1 block text-xs text-content-muted">{description}</span>
              </button>
            );
          })}
        </div>
      </Section>
    </div>
  );
}
