import 'server-only';
import { siteUrl } from './auth';

/**
 * Email alerts through Resend, sent from JP's verified jpsilvadigital.com domain.
 *
 *   RESEND_API_KEY  a sending key from JP's Resend account (scoped to jpsilvadigital.com)
 *   EMAIL_FROM      e.g. "JP Silva Digital <portal@jpsilvadigital.com>"
 *   ADMIN_EMAIL     where JP's own alerts go
 *
 * Without a key nothing is sent (logged instead). Sending never throws: an email problem
 * must not undo the action that triggered it.
 */
export async function sendEmail(to: string | string[], subject: string, lines: string[], path?: string) {
  const recipients = (Array.isArray(to) ? to : [to]).map((s) => s.trim()).filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
  if (!recipients.length) return;
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM || 'JP Silva Digital <portal@jpsilvadigital.com>';
  const link = path ? `${siteUrl()}${path}` : null;
  const cleanSubject = subject.replace(/[\r\n]+/g, ' ').slice(0, 180);
  if (!key) {
    console.info(`[email skipped: RESEND_API_KEY not set] ${cleanSubject} → ${recipients.length} recipient(s)`);
    return;
  }
  const text = [...lines, ...(link ? ['', link] : []), '', '— JP Silva Digital Client Hub'].join('\n');
  const html = `<div style="background:#f6f8fc;padding:28px 14px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#10182b">
<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e4e9f2;border-radius:20px;padding:28px">
<div style="display:inline-block;background:#2f5cf0;color:#fff;font-weight:800;border-radius:10px;padding:6px 9px;font-size:13px">JP</div>
<span style="font-weight:800;margin-left:8px">JP Silva Digital</span>
<h1 style="font-size:19px;margin:22px 0 10px">${esc(cleanSubject)}</h1>
${lines.map((l) => `<p style="margin:0 0 10px;line-height:1.55;color:#33405a">${esc(l)}</p>`).join('')}
${link ? `<p style="margin:22px 0 0"><a href="${esc(link)}" style="background:#2f5cf0;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:999px;display:inline-block">Open in Client Hub</a></p>` : ''}
</div></div>`;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: recipients, subject: cleanSubject, text, html }),
    });
    if (!res.ok) console.error(`email failed: HTTP ${res.status} for "${cleanSubject}"`);
  } catch {
    console.error(`email failed: network error for "${cleanSubject}"`);
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

export const adminEmail = () => process.env.ADMIN_EMAIL || '';

type Db = { from: (t: string) => any }; // biome-ignore lint: untyped supabase client

/** Emails of everyone with portal access to a business (needs admin RLS). */
export async function memberEmails(db: Db, clientId: string): Promise<string[]> {
  const { data: m } = await db.from('client_members').select('user_id').eq('client_id', clientId);
  const ids = (m ?? []).map((r: { user_id: string }) => r.user_id);
  if (!ids.length) return [];
  const { data: p } = await db.from('profiles').select('email').in('id', ids);
  return (p ?? []).map((r: { email: string }) => r.email);
}

export async function businessName(db: Db, clientId: string): Promise<string> {
  const { data } = await db.from('clients').select('business_name').eq('id', clientId).maybeSingle();
  return data?.business_name ?? 'A client';
}
