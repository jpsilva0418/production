// The deposit, right after signing (owner decision, 30 Nov 2026).
//
// When a bride signs her contract, her payment schedule is set up from the amounts in
// the contract (deposit now, balance before the wedding) and she goes straight to Stripe
// to pay the deposit. If it is still unpaid ~30 minutes later she gets one reminder with
// a link that opens the payment, and Leti is told she is waiting on it. When it is paid,
// Leti is notified and the date is marked reserved.
import { brideLink } from './auth';
import { balanceDueDate } from './contract';
import { type Db, newId, now, stmt } from './db';
import { depositReminderMail, finalReminderMail, sendMail } from './email';
import type { Config, Env } from './env';
import { firstName, longDate, money, todayIso } from './format';
import { type Agreement, balanceLeft, ledgerFor, type Wedding } from './model';
import { notifyAdmins } from './notify';

export const REMIND_AFTER_MINUTES = 30;

/**
 * Sets up her schedule from the signed contract (only if Leti hasn't already added a
 * deposit or balance line) and returns the deposit line still to pay, if any.
 */
export async function scheduleFromContract(
  db: Db,
  w: Wedding,
  a: Agreement,
): Promise<{ id: string; due: number } | null> {
  const total = a.total_cents ?? w.quote_cents;
  const deposit = a.deposit_cents ?? (total ? Math.round(total * 0.25) : null);
  const existing = await db.first(
    `SELECT 1 AS x FROM charges WHERE wedding_id = ? AND status = 'open' AND kind IN ('retainer', 'balance')`,
    w.id,
  );
  if (!existing && deposit && deposit > 0) {
    const t = now();
    await db.batch([
      stmt(
        `INSERT INTO charges (id, wedding_id, kind, label, amount_cents, due_date, status, created_by, created_at)
         VALUES (?, ?, 'retainer', ?, ?, ?, 'open', ?, ?)`,
        newId(),
        w.id,
        'Deposit · secures your date',
        deposit,
        todayIso(),
        a.created_by,
        t,
      ),
      ...(total && total > deposit
        ? [
            stmt(
              `INSERT INTO charges (id, wedding_id, kind, label, amount_cents, due_date, status, created_by, created_at)
               VALUES (?, ?, 'balance', ?, ?, ?, 'open', ?, ?)`,
              newId(),
              w.id,
              'Remaining balance',
              total - deposit,
              a.balance_due ?? balanceDueDate(w.wedding_date),
              a.created_by,
              t,
            ),
          ]
        : []),
    ]);
  }
  return depositDue(db, w.id);
}

/** Her first deposit line that still has something to pay. */
export async function depositDue(db: Db, weddingId: string): Promise<{ id: string; due: number } | null> {
  const l = await ledgerFor(db, weddingId);
  for (const c of l.charges) {
    if (c.kind !== 'retainer' || c.amount_cents <= 0) continue;
    const due = c.amount_cents - c.paidVerified - c.paidUnverified;
    if (due > 0) return { id: c.id, due };
  }
  return null;
}

interface CronCtx {
  env: Env;
  cfg: Config;
  db: Db;
}

/** One reminder per deposit line, ~30 minutes after she signed, if it is still unpaid. */
export async function remindDeposits(ctx: CronCtx, origin: string): Promise<number> {
  if (ctx.cfg.stripeMode === 'disabled') return 0;
  const cutoff = new Date(Date.now() - REMIND_AFTER_MINUTES * 60_000).toISOString();
  const rows = await ctx.db.all<{
    id: string;
    wedding_id: string;
    bride_name: string;
    bride_email: string;
    uid: string;
  }>(
    `SELECT c.id, c.wedding_id, w.bride_name, w.bride_email, w.client_user_id AS uid
       FROM charges c JOIN weddings w ON w.id = c.wedding_id
      WHERE c.kind = 'retainer' AND c.status = 'open' AND c.amount_cents > 0 AND c.reminded_at IS NULL
        AND w.status = 'active' AND w.client_user_id IS NOT NULL AND w.date_reserved = 0
        AND EXISTS (SELECT 1 FROM signatures s JOIN agreements g ON g.id = s.agreement_id
                     WHERE g.wedding_id = w.id AND g.kind = 'agreement' AND g.status = 'signed' AND s.signed_at < ?)
        AND c.created_at < ?
      LIMIT 20`,
    cutoff,
    cutoff,
  );
  let sent = 0;
  for (const r of rows) {
    const due = await depositDue(ctx.db, r.wedding_id);
    // Claim first: only the run that sets reminded_at sends, so she never gets two.
    const claimed = await ctx.db.first(
      `UPDATE charges SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL RETURNING id`,
      now(),
      r.id,
    );
    if (!claimed || !due || due.id !== r.id) continue;
    const link = await brideLink(ctx, r.uid, `/my/pay/${r.id}`);
    await sendMail(
      ctx,
      depositReminderMail(r.bride_email, firstName(r.bride_name), money(due.due), link, r.wedding_id, r.id),
    );
    await notifyAdmins(ctx, origin, {
      kind: 'payment_waiting',
      title: `${r.bride_name} hasn’t paid her deposit yet`,
      body: `${money(due.due)} — we emailed her a reminder with her payment link.`,
      href: `/admin/weddings/${r.wedding_id}/payments`,
      weddingId: r.wedding_id,
    });
    sent++;
  }
  return sent;
}

/** After a payment: once her deposit is fully paid, her date is reserved. */
export async function afterPayment(
  ctx: CronCtx & { defer?(p: Promise<unknown>): void },
  origin: string,
  weddingId: string,
  amountCents: number,
  notify = true,
) {
  const w = await ctx.db.first<{ bride_name: string; date_reserved: number }>(
    'SELECT bride_name, date_reserved FROM weddings WHERE id = ?',
    weddingId,
  );
  if (!w) return;
  const hasDeposit = await ctx.db.first(
    `SELECT 1 AS x FROM charges WHERE wedding_id = ? AND kind = 'retainer' AND status = 'open' AND amount_cents > 0`,
    weddingId,
  );
  const reserved = !w.date_reserved && hasDeposit && !(await depositDue(ctx.db, weddingId));
  if (reserved)
    await ctx.db.run('UPDATE weddings SET date_reserved = 1, updated_at = ? WHERE id = ?', now(), weddingId);
  if (!notify) return;
  await notifyAdmins(ctx, origin, {
    kind: 'payment_received',
    title: `${w.bride_name} paid ${money(amountCents)}`,
    body: reserved ? 'Deposit complete — her date is reserved.' : 'Card payment received through Stripe.',
    href: `/admin/weddings/${weddingId}/payments`,
    weddingId,
  });
}

/** A week before the balance is due (5 days before the wedding), one reminder if she
 *  still owes anything. Leti is told too. */
export async function remindFinal(ctx: CronCtx, origin: string): Promise<number> {
  if (ctx.cfg.stripeMode === 'disabled') return 0;
  const today = todayIso();
  const rows = await ctx.db.all<Wedding>(
    `SELECT * FROM weddings WHERE status = 'active' AND client_user_id IS NOT NULL AND wedding_date IS NOT NULL
       AND wedding_date > ? AND wedding_date <= date(?, '+12 days')`,
    today,
    today,
  );
  let sent = 0;
  for (const w of rows) {
    const due = balanceDueDate(w.wedding_date);
    if (!due) continue;
    const left = balanceLeft(await ledgerFor(ctx.db, w.id), w.quote_cents);
    if (left <= 0) continue;
    const link = await brideLink(ctx, w.client_user_id, '/my/payments#pay-any');
    const r = await sendMail(
      ctx,
      finalReminderMail(w.bride_email, firstName(w.bride_name), money(left), longDate(due), link, w.id),
    );
    if (r === 'duplicate') continue;
    await notifyAdmins(ctx, origin, {
      kind: 'payment_waiting',
      title: `${w.bride_name}’s balance is due ${longDate(due)}`,
      body: `${money(left)} still to pay — we sent her a reminder.`,
      href: `/admin/weddings/${w.id}/payments`,
      weddingId: w.id,
    });
    sent++;
  }
  return sent;
}
