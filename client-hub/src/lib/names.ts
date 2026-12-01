/** "grace lee" / "GRACE LEE" → "Grace"; names typed with capitals stay as typed. */
export function firstName(name: string) {
  const first = name.trim().split(/\s+/)[0] ?? '';
  if (!first) return '';
  const tidy = first === first.toLowerCase() || first === first.toUpperCase();
  return tidy ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : first;
}
