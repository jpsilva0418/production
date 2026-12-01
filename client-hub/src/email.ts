// Outgoing email. Every message is recorded in `email_outbox`. In capture mode (dev,
// tests, preview) NOTHING is ever sent — the message is only recorded — so a test or
// preview can never email a real bride. Live mode needs both EMAIL_MODE=live and a key,
// and can be further restricted to an allow-list of recipients.
import { type Db, newId, now } from './db';
import type { Config, Env } from './env';
import { esc } from './html';

export interface Mail {
  kind:
    | 'invite'
    | 'login'
    | 'agreement_ready'
    | 'agreement_signed'
    | 'agreement_reminder'
    | 'receipt'
    | 'deposit_reminder'
    | 'portal_link'
    | 'final_reminder'
    | 'inquiry_pricing'
    | 'inquiry_choice'
    | 'inquiry_followup'
    | 'inquiry_decline'
    | 'notice'
    | 'academy';
  to: string;
  subject: string;
  /** Plain-text body. `{link}` is replaced with `link` when sending. */
  text: string;
  link?: string;
  weddingId?: string;
  /** If set, a second message with the same key is silently skipped. */
  dedupeKey?: string;
  /** Files sent with the message (e.g. the pricing guide PDF). Never stored in the log. */
  attachments?: { filename: string; content: Uint8Array }[];
  /** Sender override (the Academy writes from its own address). */
  from?: string;
  replyTo?: string;
  /** Extra headers, e.g. List-Unsubscribe for automated Academy email. */
  headers?: Record<string, string>;
}

export type MailResult = 'captured' | 'sent' | 'failed' | 'blocked' | 'duplicate';

interface MailCtx {
  env: Env;
  cfg: Config;
  db: Db;
}

const DEFAULT_FROM = 'Leti Silva Beauty <bridal@letisilvabeauty.com>';

function toHtml(text: string): string {
  const body = esc(text)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#7d6449">$1</a>')
    .replace(/\n/g, '<br>');
  return `<div style="background:#f6f4ee;padding:32px 16px;font-family:Helvetica,Arial,sans-serif;color:#231c17"><div style="max-width:520px;margin:0 auto;background:#fdfcf8;border:1px solid #d9d1c6;padding:32px"><p style="font-family:Georgia,serif;font-style:italic;font-size:24px;margin:0 0 4px">Leti Silva</p><p style="font-size:10px;letter-spacing:3px;text-transform:uppercase;color:#8c7257;margin:0 0 24px">The Bridal Atelier</p><div style="font-size:15px;line-height:1.6">${body}</div></div></div>`;
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function sendMail(ctx: MailCtx, mail: Mail): Promise<MailResult> {
  const live = ctx.cfg.emailMode === 'live';
  const full = mail.text.replaceAll('{link}', mail.link ?? '');
  // A private link is a credential. Keep it in the recorded copy only when nothing is
  // sent (capture mode, synthetic data); never store a link that was really emailed.
  const recorded = live ? mail.text.replaceAll('{link}', '[private link — not stored]') : full;
  const id = newId();
  const inserted = await ctx.db.first<{ id: string }>(
    `INSERT INTO email_outbox (id, kind, to_email, subject, body_text, status, dedupe_key, wedding_id, created_at)
     VALUES (?, ?, ?, ?, ?, 'captured', ?, ?, ?)
     ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
    id,
    mail.kind,
    mail.to,
    mail.subject,
    recorded,
    mail.dedupeKey ?? null,
    mail.weddingId ?? null,
    now(),
  );
  if (!inserted) return 'duplicate';
  if (!live) return 'captured';

  const allow = (ctx.env.EMAIL_ALLOWLIST ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allow.length > 0 && !allow.includes(mail.to.toLowerCase())) {
    await ctx.db.run(
      `UPDATE email_outbox SET status = 'blocked', error = 'recipient not on allow-list' WHERE id = ?`,
      id,
    );
    return 'blocked';
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${ctx.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: mail.from || ctx.env.EMAIL_FROM || DEFAULT_FROM,
        ...(mail.replyTo ? { reply_to: [mail.replyTo] } : {}),
        ...(mail.headers ? { headers: mail.headers } : {}),
        to: [mail.to],
        subject: mail.subject,
        text: full,
        html: toHtml(full),
        ...(mail.attachments?.length
          ? {
              attachments: mail.attachments.map((a) => ({
                filename: a.filename,
                content: toBase64(a.content),
              })),
            }
          : {}),
      }),
    });
    if (!res.ok) {
      await ctx.db.run(
        `UPDATE email_outbox SET status = 'failed', error = ? WHERE id = ?`,
        `HTTP ${res.status}`,
        id,
      );
      return 'failed';
    }
    const data = (await res.json().catch(() => ({}))) as { id?: string };
    await ctx.db.run(
      `UPDATE email_outbox SET status = 'sent', provider_id = ? WHERE id = ?`,
      data.id ?? null,
      id,
    );
    return 'sent';
  } catch (err) {
    await ctx.db.run(
      `UPDATE email_outbox SET status = 'failed', error = ? WHERE id = ?`,
      String(err).slice(0, 200),
      id,
    );
    return 'failed';
  }
}

// ── The only automated messages this portal sends ─────────────────────────────
const sign = '\n\nWith care,\nLeti Silva Beauty\nbridal@letisilvabeauty.com';

export function inviteMail(
  to: string,
  brideFirstName: string,
  link: string,
  days: number,
  weddingId: string,
  reason: '' | 'agreement' | 'message' = '',
): Mail {
  const lead =
    reason === 'agreement'
      ? 'Your bridal contract is ready for you to review and sign. It is waiting in your private portal, where you can read it, sign it, or decline with comments if anything needs changing.'
      : reason === 'message'
        ? 'Leticia sent you a message. You can read it and reply in your private portal.'
        : 'Leti has opened a private space for your wedding: your details, inspiration, agreement and payments in one calm place.';
  return {
    kind: 'invite',
    to,
    weddingId,
    link,
    subject:
      reason === 'agreement'
        ? 'Your bridal contract is ready to sign — Leti Silva Beauty'
        : reason === 'message'
          ? 'A message from Leticia — Leti Silva Beauty'
          : 'Your private bridal portal — Leti Silva Beauty',
    text: `Hello ${brideFirstName},\n\n${lead}\n\nOpen your portal:\n{link}\n\n${days === 0 ? 'This personal link works once' : `This personal link works once and expires in ${days} day${days === 1 ? '' : 's'}`}. After that, you can always sign in at the Client Portal link on letisilvabeauty.com with this email address. Please do not forward it.${sign}`,
  };
}

export function loginMail(to: string, firstName: string, link: string, hours: number): Mail {
  return {
    kind: 'login',
    to,
    link,
    subject: 'Your sign-in link — The Bridal Atelier',
    text: `Hello ${firstName},\n\nHere is your sign-in link for The Bridal Atelier:\n{link}\n\n${hours ? `It works once, within ${hours} hours.` : 'It keeps working — open it any time, on any device.'} You will then stay signed in on that device. If you did not ask for it, you can safely ignore this email.${sign}`,
  };
}

export function agreementReadyMail(
  to: string,
  firstName: string,
  link: string,
  weddingId: string,
  agreementId: string,
): Mail {
  return {
    kind: 'agreement_ready',
    to,
    weddingId,
    link,
    dedupeKey: `agreement-ready:${agreementId}`,
    subject: 'Your bridal agreement is ready to review',
    text: `Hello ${firstName},\n\nYour bridal agreement is ready in your private portal. Take your time reading it, and reach out with any questions before signing.\n\n{link}${sign}`,
  };
}

export function agreementReminderMail(
  to: string,
  firstName: string,
  link: string,
  weddingId: string,
  agreementId: string,
): Mail {
  return {
    kind: 'agreement_reminder',
    to,
    weddingId,
    link,
    dedupeKey: `agreement-reminder:${agreementId}`,
    subject: 'A gentle reminder — your bridal agreement',
    text: `Hello ${firstName},\n\nA gentle reminder that your bridal agreement is waiting in your portal whenever you are ready. This is the only reminder we will send.\n\n{link}${sign}`,
  };
}

export function agreementSignedMail(
  to: string,
  name: string,
  link: string,
  weddingId: string,
  agreementId: string,
  forAdmin: boolean,
): Mail {
  return {
    kind: 'agreement_signed',
    to,
    weddingId,
    link,
    dedupeKey: `agreement-signed:${agreementId}:${forAdmin ? 'admin' : 'client'}`,
    subject: forAdmin ? `Agreement signed — ${name}` : 'Your signed bridal agreement',
    text: forAdmin
      ? `${name} has signed her bridal agreement. The signed copy and signature record are in her profile:\n{link}`
      : `Hello ${name},\n\nThank you — your signed bridal agreement is saved in your portal, where you can download a copy at any time:\n{link}${sign}`,
  };
}

/** Sent once, ~30 minutes after she signs, if her deposit is still unpaid. */
export function depositReminderMail(
  to: string,
  firstName: string,
  amount: string,
  link: string,
  weddingId: string,
  chargeId: string,
): Mail {
  return {
    kind: 'deposit_reminder',
    to,
    weddingId,
    link,
    dedupeKey: `deposit-reminder:${chargeId}`,
    subject: 'Secure your date — complete your deposit',
    text: `Hi ${firstName},\n\nThank you for signing your bridal agreement! Your date is held for you once your ${amount} deposit is complete. You can pay securely here — it only takes a minute:\n{link}\n\nIf you have any questions, just reply to this email.${sign}`,
  };
}

/** Her personal link to her portal (Leti's "Send her portal link"). */
export function portalLinkMail(to: string, firstName: string, link: string, weddingId: string): Mail {
  return {
    kind: 'portal_link',
    to,
    weddingId,
    link,
    subject: 'Your private bridal portal — Leti Silva Beauty',
    text: `Hi ${firstName},\n\nYour private bridal portal is ready. Everything for your wedding is in one place — your details, your contract, payments and receipts, inspiration photos, and messages with me.\n\nOpen it here (this link always works, on any device):\n{link}${sign}`,
  };
}

/** A week before her balance is due, if anything is still owed. */
export function finalReminderMail(
  to: string,
  firstName: string,
  amount: string,
  due: string,
  link: string,
  weddingId: string,
): Mail {
  return {
    kind: 'final_reminder',
    to,
    weddingId,
    link,
    dedupeKey: `final-reminder:${weddingId}:${due}`,
    subject: `Friendly reminder — your balance is due ${due}`,
    text: `Hi ${firstName},\n\nYour wedding is almost here! Just a friendly reminder that your remaining balance of ${amount} is due by ${due}. You can pay securely in your portal — all at once or in parts:\n{link}\n\nThank you so much!${sign}`,
  };
}

export function receiptMail(
  to: string,
  firstName: string,
  amount: string,
  link: string,
  weddingId: string,
  providerRef: string,
  extra: { forWhat?: string; remaining?: string; pdf?: Uint8Array | null } = {},
): Mail {
  return {
    kind: 'receipt',
    to,
    weddingId,
    link,
    dedupeKey: `receipt:${providerRef}`,
    subject: `Payment received — ${amount}`,
    text: `Hello ${firstName},\n\nThank you — we have received your payment of ${amount}${extra.forWhat ? ` for ${extra.forWhat}` : ''}.${extra.remaining ? `\nRemaining balance: ${extra.remaining}` : ''}\n\nYour receipt is attached, and saved in your portal under Payments:\n{link}${sign}`,
    ...(extra.pdf
      ? { attachments: [{ filename: 'Leti Silva Beauty receipt.pdf', content: extra.pdf }] }
      : {}),
  };
}
