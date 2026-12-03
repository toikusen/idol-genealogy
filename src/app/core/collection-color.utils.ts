/** Member colours arrive as free text (`#D05253`, `red`, `#9175c0 `, null). */

const NAMED: Record<string, string> = {
  red: '#e53935', purple: '#8e44ad', yellow: '#f6d32d', blue: '#2f6fde', green: '#2e9e5b',
  pink: '#f08bb0', orange: '#f28c28', white: '#ffffff', black: '#1a1a1a',
};

/** Returns `#rrggbb` (lowercase), or null when the value is missing or not a colour we can trust. */
export function normalizeMemberColor(raw: string | null | undefined): string | null {
  const value = raw?.trim().toLowerCase();
  if (!value) return null;
  if (/^#[0-9a-f]{6}$/.test(value)) return value;
  if (/^#[0-9a-f]{3}$/.test(value)) return '#' + [...value.slice(1)].map(c => c + c).join('');
  return NAMED[value] ?? null;
}

/** WCAG relative luminance of `#rrggbb`. */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const INK = '#211b38';
const PAPER = '#ffffff';

/** Ink or paper, whichever reads better on `hex`. */
export function readableOn(hex: string): string {
  const l = luminance(hex);
  const onInk = (l + 0.05) / (luminance(INK) + 0.05);
  const onPaper = 1.05 / (l + 0.05);
  return onInk >= onPaper ? INK : PAPER;
}
