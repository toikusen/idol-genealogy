/**
 * members.birthdate is text: `MM-DD`, or legacy `YYYY-MM-DD`.
 * A day of `00` means only the month is known (e.g. `06-00`).
 */
const BIRTHDATE_RE = /^(?:\d{4}-)?(\d{1,2})-(\d{1,2})$/;

/** Month 1–12 and day (0 = unknown), or null when the value is empty or unparsable. */
function parseBirthdate(value: string | null | undefined): { month: number; day: number } | null {
  const m = value?.match(BIRTHDATE_RE);
  if (!m) return null;
  const month = +m[1];
  return month >= 1 && month <= 12 ? { month, day: +m[2] } : null;
}

/** `6月5日`, or `6月` when the day is unknown; `fallback` for empty or unparsable values. */
export function formatBirthdate(value: string | null | undefined, fallback = '—'): string {
  const b = parseBirthdate(value);
  if (!b) return fallback;
  return b.day ? `${b.month}月${b.day}日` : `${b.month}月`;
}

/** True only when both month and day are known. */
export function hasBirthDay(value: string | null | undefined): boolean {
  return !!parseBirthdate(value)?.day;
}

/**
 * Days from `todayMidnight` to the next birthday (0 = today).
 * Null when the day is unknown, so a month-only birthdate never enters a countdown.
 */
export function daysUntilBirthday(value: string | null | undefined, todayMidnight: Date): number | null {
  const b = parseBirthdate(value);
  if (!b?.day) return null;
  let next = new Date(todayMidnight.getFullYear(), b.month - 1, b.day);
  if (next < todayMidnight) next = new Date(todayMidnight.getFullYear() + 1, b.month - 1, b.day);
  return Math.round((next.getTime() - todayMidnight.getTime()) / 86_400_000);
}

/** Days a birthday month can have; no year, so February allows 29. Selects give strings, so coerce. */
export function birthDaysInMonth(month: number | string): number {
  const m = Number(month);
  return m === 2 ? 29 : [4, 6, 9, 11].includes(m) ? 30 : 31;
}

/**
 * Month/day selectors → `MM-DD`. A month without a day keeps `MM-00`, so saving
 * a member whose day is unknown does not erase the month. No month → null.
 * A day past the month's end (31 left over after switching to April) counts as unchosen.
 */
export function composeBirthdate(month: number | string, day: number | string): string | null {
  const m = Number(month), d = Number(day);
  if (!m) return null;
  const knownDay = d && d <= birthDaysInMonth(m) ? d : 0;
  return `${String(m).padStart(2, '0')}-${String(knownDay).padStart(2, '0')}`;
}
