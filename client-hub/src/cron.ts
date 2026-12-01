// Daily housekeeping and the single, restrained agreement reminder.
import { runAcademyCron } from './academy/crm';
import { brideLink, purgeExpired } from './auth';
import { d1, ensureMigrated, now } from './db';
import { remindDeposits, remindFinal } from './deposit';
import { agreementReminderMail, sendMail } from './email';
import { type Env, readConfig } from './env';
import { firstName } from './format';
import { catchUpReplies, runFollowups } from './inquiries';
import { getSetting } from './model';

const REMIND_AFTER_DAYS = 3;

/**
 * Runs every 5 minutes. The deposit reminder needs that pace; everything else is the
 * once-a-day housekeeping (daily = the first run after 14:00 UTC, or any manual run).
 */
export async function runCron(env: Env, daily = true): Promise<{ reminders: number; deposits: number }> {
  if (!env.DB) return { reminders: 0, deposits: 0 };
  await ensureMigrated(env.DB);
  const db = d1(env.DB);
  const cfg = readConfig(env);
  const deposits = env.PUBLIC_ORIGIN
    ? await remindDeposits({ env, cfg, db }, env.PUBLIC_ORIGIN).catch((err) => {
        console.error('deposit reminders failed', err);
        return 0;
      })
    : 0;
  if (!daily) return { reminders: 0, deposits };
  if (env.PUBLIC_ORIGIN)
    await remindFinal({ env, cfg, db }, env.PUBLIC_ORIGIN).catch((err) =>
      console.error('final reminders failed', err),
    );
  await purgeExpired(db);
  // Inquiry follow-ups run whatever the signing setting is.
  if (env.PUBLIC_ORIGIN)
    await catchUpReplies({ env, cfg, db }, env.PUBLIC_ORIGIN).catch((err) =>
      console.error('inquiry catch-up failed', err),
    );
  await runFollowups({ env, cfg, db }).catch((err) => console.error('inquiry follow-ups failed', err));
  // Academy: lead nurture, win-back and to-do reminders (needs a canonical origin for links).
  if (env.PUBLIC_ORIGIN)
    await runAcademyCron({ env, cfg, db }, env.PUBLIC_ORIGIN).catch((err) =>
      console.error('academy cron failed', err),
    );

  // No reminders while signing is switched off (there would be nothing she could do),
  // or without a canonical address to link to.
  if (cfg.signingMode === 'disabled' || !env.PUBLIC_ORIGIN) return { reminders: 0, deposits };
  if ((await getSetting(db, 'agreement_reminder')) !== 'on') return { reminders: 0, deposits };

  const cutoff = new Date(Date.now() - REMIND_AFTER_DAYS * 86400_000).toISOString();
  const due = await db.all<{
    id: string;
    wedding_id: string;
    bride_name: string;
    bride_email: string;
    uid: string;
  }>(
    `SELECT a.id, a.wedding_id, w.bride_name, w.bride_email, u.id AS uid
       FROM agreements a JOIN weddings w ON w.id = a.wedding_id JOIN users u ON u.id = w.client_user_id
      WHERE a.status = 'sent' AND a.reminder_sent_at IS NULL AND a.sent_at < ?
        AND w.status = 'active' AND u.status = 'active'
      LIMIT 20`,
    cutoff,
  );
  let reminders = 0;
  for (const a of due) {
    // Claim first: only the run that flips reminder_sent_at may send. The email itself
    // also carries a dedupe key, so a bride can never receive this reminder twice.
    const claimed = await db.first(
      `UPDATE agreements SET reminder_sent_at = ? WHERE id = ? AND reminder_sent_at IS NULL AND status = 'sent' RETURNING id`,
      now(),
      a.id,
    );
    if (!claimed) continue;
    const result = await sendMail(
      { env, cfg, db },
      agreementReminderMail(
        a.bride_email,
        firstName(a.bride_name),
        await brideLink({ db, env }, a.uid, '/my/agreement'),
        a.wedding_id,
        a.id,
      ),
    );
    if (result !== 'duplicate') reminders++;
  }
  return { reminders, deposits };
}
