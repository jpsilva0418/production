export const usd = (cents: number | string | null | undefined) => {
  if (cents === null || cents === undefined || cents === '') return '—';
  const n = Number(cents);
  return `$${(n / 100).toLocaleString('en-US', { minimumFractionDigits: n % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
};

/** "1,350" / "$1350.50" → cents; null for anything else. */
export function parseMoney(input: FormDataEntryValue | null): number | null {
  const s = String(input ?? '').replace(/[$,\s]/g, '');
  if (!s) return null;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export const shortDate = (iso: string | null | undefined) =>
  iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

export const text = (fd: FormData, k: string, max = 500) => String(fd.get(k) ?? '').trim().slice(0, max);

export const STAGES = [
  ['proposal', 'Proposal'],
  ['contract', 'Contract'],
  ['build', 'In build'],
  ['review', 'Review'],
  ['live', 'Live'],
  ['care', 'Care plan'],
  ['closed', 'Closed'],
] as const;
export const stageLabel = (s: string) => STAGES.find(([k]) => k === s)?.[1] ?? s;

export const REQUEST_STATUS: Record<string, [string, string]> = {
  new: ['New', 'bg-blue-soft text-accent-dk'],
  in_progress: ['In progress', 'bg-amber-soft text-amber-t'],
  waiting: ['Waiting on you', 'bg-red-soft text-red-t'],
  quoted: ['Quote to approve', 'bg-amber-soft text-amber-t'],
  done: ['Done', 'bg-green-soft text-green-t'],
  declined: ['Declined', 'bg-panel text-graphite'],
};
export const REQUEST_KINDS: Record<string, string> = {
  change: 'Change',
  fix: 'Something is broken',
  content: 'New content',
  new: 'New feature/page',
  question: 'Question',
  production: 'Photo/video shoot',
};
