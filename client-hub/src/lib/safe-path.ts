/** Only same-site paths are followed after sign-in ("//evil.example" is another host). */
export function safePath(p: string | null | undefined): string | null {
  if (!p || !p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\')) return null;
  return p;
}
