export const money = (cents: number | null | undefined): string => {
  if (cents === null || cents === undefined) return '—';
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString('en-US');
  return `${cents < 0 ? '−' : ''}$${dollars}.${String(abs % 100).padStart(2, '0')}`;
};

/** "1,350" / "1350.50" / "$1,350" → cents. Null for anything that is not a plain amount. */
export function parseMoney(input: string): number | null {
  const s = input.replace(/[$,\s]/g, '');
  if (!/^-?\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const isIsoDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** 2027-06-20 → "June 20, 2027". Calendar dates are shown as entered, never shifted by a time zone. */
export function longDate(iso: string | null | undefined): string {
  if (!iso || !isIsoDate(iso)) return 'Date to be confirmed';
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

export const monthLabel = (ym: string): string => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return `${MONTHS[m - 1]?.slice(0, 3)} ${y}`;
};

export function shortStamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${MONTHS[d.getUTCMonth()]?.slice(0, 3)} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export const todayIso = () => new Date().toISOString().slice(0, 10);

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || '·';

/** "grace lee" / "GRACE LEE" → "Grace"; names already typed with capitals stay as typed. */
export const firstName = (name: string) => {
  const first = name.trim().split(/\s+/)[0] ?? '';
  if (!first) return '';
  const tidy = first === first.toLowerCase() || first === first.toUpperCase();
  return tidy ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : first;
};
