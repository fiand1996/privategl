const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export interface LocalCalendar {
  year: number;
  month: number;
  day: number;
  localShiftMs: number;
}

export function formatShortDate(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatMonthLabel(year: number, month: number): string {
  const name = MONTH_NAMES[month - 1] || String(month);
  return `${name} ${year}`;
}

export function b64uEncode(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

export function b64uDecode(encoded: string): string {
  try {
    return Buffer.from(encoded, "base64url").toString("utf8");
  } catch {
    return "";
  }
}

export function resolveLocalCalendar(
  localDate?: string,
  tzOffsetMinutes = 0
): LocalCalendar {
  const safeOffset = Math.max(-840, Math.min(840, Math.trunc(tzOffsetMinutes || 0)));
  const localShiftMs = -safeOffset * 60_000;

  if (localDate && /^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
    const [y, m, d] = localDate.split("-").map(Number);
    if (y >= 1970 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { year: y, month: m, day: d, localShiftMs };
    }
  }

  const shifted = new Date(Date.now() + localShiftMs);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    localShiftMs,
  };
}

export function localDayBoundsUtc(
  year: number,
  month: number,
  day: number,
  localShiftMs: number,
  dayDeltaStart = 0,
  dayDeltaEnd = 0
): { start: Date; end: Date } {
  const start = new Date(
    Date.UTC(year, month - 1, day + dayDeltaStart, 0, 0, 0, 0) - localShiftMs
  );
  const end = new Date(
    Date.UTC(year, month - 1, day + dayDeltaEnd, 23, 59, 59, 999) - localShiftMs
  );
  return { start, end };
}

export function localMonthBoundsUtc(
  year: number,
  month: number,
  localShiftMs: number
): { start: Date; end: Date } {
  const start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0) - localShiftMs);
  const end = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999) - localShiftMs);
  return { start, end };
}

export function buildWindowMmdds(
  year: number,
  month: number,
  day: number,
  radiusDays: number
): string[] {
  const list: string[] = [];
  for (let delta = -radiusDays; delta <= radiusDays; delta++) {
    const dt = new Date(Date.UTC(year, month - 1, day + delta));
    const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(dt.getUTCDate()).padStart(2, "0");
    list.push(`${mm}-${dd}`);
  }
  return list;
}
