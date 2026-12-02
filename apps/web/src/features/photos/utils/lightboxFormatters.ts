export const SLIDESHOW_INTERVALS = [3, 5, 10] as const;

export interface RegionCropBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function formatLightboxBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[idx]}`;
}

export function formatShutterSpeed(raw: string | null): string {
  if (!raw) return "—";
  if (raw.includes("/")) return `${raw}s`;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return raw;
  if (num < 1) {
    const reciprocal = Math.round(1 / num);
    return reciprocal > 1 ? `1/${reciprocal}s` : `${num}s`;
  }
  return `${Number.isInteger(num) ? num : num.toFixed(1)}s`;
}

export function formatVideoDuration(seconds: number | null): string | null {
  if (!seconds || seconds <= 0) return null;
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function toDatetimeLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
