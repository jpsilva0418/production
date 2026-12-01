// SAMPLE DATA — fictional brides for the preview, local development and tests only.
// Every name, date, amount and email below is invented (addresses use example.com,
// which can never receive mail). Reachable only when preview tools are on, which
// readConfig makes impossible in production.
import down0001 from '../migrations-down/0001_init.down.sql';
import down0002 from '../migrations-down/0002_inquiries.down.sql';
import down0003 from '../migrations-down/0003_avatars.down.sql';
import down0004 from '../migrations-down/0004_guides.down.sql';
import down0005 from '../migrations-down/0005_messages.down.sql';
import down0006 from '../migrations-down/0006_provider_signatures.down.sql';
import down0007 from '../migrations-down/0007_academy.down.sql';
import down0008 from '../migrations-down/0008_profile_delete.down.sql';
import down0009 from '../migrations-down/0009_journey_payments.down.sql';
import down0010 from '../migrations-down/0010_receipt_proof.down.sql';
import down0011 from '../migrations-down/0011_timeline.down.sql';

/** Every rollback script, newest first. */
const downSql = `${down0011}\n${down0010}\n${down0009}\n${down0008}\n${down0007}\n${down0006}\n${down0005}\n${down0004}\n${down0003}\n${down0002}\n${down0001}`;

import { sha256Hex } from './crypto';
import { type Db, ensureMigrated, newId, resetMigrationMemo, splitSql, stmt } from './db';
import type { Env } from './env';
import type { FileStore } from './files';
import { createInquiry } from './inquiries';

export const SAMPLE_ADMIN = 'leti@example.com';
export const SAMPLE_CLIENT = 'olivia@example.com';

/** A tiny, valid, single-page PDF — enough for sample documents without any library. */
export function simplePdf(title: string, lines: string[]): ArrayBuffer {
  const safe = (s: string) => s.replace(/[^\x20-\x7e]/g, '').replace(/([\\()])/g, '\\$1');
  const text = [
    `BT /F2 22 Tf 72 720 Td (${safe(title)}) Tj ET`,
    ...lines.map((l, i) => `BT /F1 11 Tf 72 ${680 - i * 18} Td (${safe(l)}) Tj ET`),
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out).buffer as ArrayBuffer;
}

const SAMPLE_NOTE = 'SAMPLE DOCUMENT - fictional preview content, not a real contract or price list.';

export async function hasData(db: Db) {
  return Boolean(await db.first('SELECT 1 AS x FROM users LIMIT 1'));
}

/** Preview-only: drop everything (using the tested rollback script) and start clean. */
export async function wipeAll(env: Env, files: FileStore) {
  if (!env.DB) return;
  // One statement at a time: on an empty database some rollback steps have nothing to
  // undo (e.g. dropping a column from a table that does not exist yet), and that's fine.
  for (const statement of [...splitSql(downSql), 'DROP TABLE IF EXISTS d1_migrations']) {
    try {
      await env.DB.prepare(statement).run();
    } catch {
      // already absent
    }
  }
  resetMigrationMemo();
  await ensureMigrated(env.DB);
  await files.clear();
}

export async function seedSample(env: Env, db: Db, files: FileStore): Promise<'seeded' | 'skipped'> {
  if (await hasData(db)) return 'skipped';
  const t = new Date().toISOString();
  const ago = (days: number) => new Date(Date.now() - days * 86400_000).toISOString();
  const admin = newId();
  const olivia = newId();
  const w = { olivia: newId(), emma: newId(), sofia: newId(), maya: newId() };

  const wedding = (
    id: string,
    category: string,
    name: string,
    email: string,
    date: string,
    venue: string,
    location: string,
    ready: string,
    readyBy: string,
    party: number,
    collection: string,
    quote: number | null,
    stage: string,
    reserved: number,
    tz: string,
    travel: string,
    next: string,
    userId: string | null,
  ) =>
    stmt(
      `INSERT INTO weddings (id, category, bride_name, bride_email, phone, wedding_date, timezone, ready_by, venue, location, getting_ready, party_size,
         collection, quote_cents, stage, date_reserved, travel_notes, client_notes, private_notes, client_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)`,
      id,
      category,
      name,
      email,
      date,
      tz,
      readyBy,
      venue,
      location,
      ready,
      party,
      collection,
      quote,
      stage,
      reserved,
      travel,
      next,
      userId,
      t,
      t,
    );

  await db.batch([
    stmt(
      `INSERT INTO users (id, email, name, role, created_at) VALUES (?, ?, 'Leticia Silva', 'admin', ?)`,
      admin,
      SAMPLE_ADMIN,
      t,
    ),
    stmt(
      `INSERT INTO users (id, email, name, role, created_at) VALUES (?, ?, 'Olivia Bennett', 'client', ?)`,
      olivia,
      SAMPLE_CLIENT,
      t,
    ),
    wedding(
      w.olivia,
      'local',
      'Olivia Bennett',
      SAMPLE_CLIENT,
      '2027-06-20',
      'The Gardens at Elm Bank',
      'Wellesley, MA',
      'The Gardens at Elm Bank',
      '11:30 AM',
      5,
      'Signature Bridal',
      135000,
      'agreement',
      1,
      'America/New_York',
      '',
      'Please read and sign your agreement. Your bridal preview will be scheduled once it is signed.',
      olivia,
    ),
    wedding(
      w.emma,
      'local',
      'Emma Hart',
      'emma@example.com',
      '2027-08-14',
      'Gibbet Hill',
      'Groton, MA',
      'Bridal suite at the venue',
      '1:00 PM',
      1,
      'Luxe Bride',
      100000,
      'proposal',
      0,
      'America/New_York',
      '',
      'Leti is preparing your proposal.',
      null,
    ),
    wedding(
      w.sofia,
      'destination',
      'Sofia Ruiz',
      'sofia@example.com',
      '2027-09-18',
      'Villa di Geggiano',
      'Tuscany, Italy',
      'Villa di Geggiano',
      '2:00 PM',
      4,
      'Custom quote',
      null,
      'inquiry',
      0,
      'Europe/Rome',
      'Travel, accommodation and assistant fees are quoted individually after review.',
      '',
      null,
    ),
    wedding(
      w.maya,
      'destination',
      'Maya Chen',
      'maya@example.com',
      '2027-10-02',
      'Quinta do Lago',
      'Algarve, Portugal',
      'Private villa',
      '12:30 PM',
      3,
      'Custom quote',
      420000,
      'proposal',
      0,
      'Europe/Lisbon',
      'Two nights of accommodation required. Flights quoted separately.',
      'Leti will send your travel proposal shortly.',
      null,
    ),
  ]);

  // Sample inspiration: brand photographs already published on the public website.
  const photos: [string, string, string, number][] = [
    [w.olivia, 'sample-window', 'Soft, luminous skin by the window', 1],
    [w.olivia, 'sample-bouquet', 'Bouquet palette', 1],
    [w.olivia, 'sample-details', 'Private reference — not yet shared', 0],
    [w.emma, 'sample-party', 'Bridal party in sage', 1],
    [w.sofia, 'sample-mirror', 'Getting-ready glow', 1],
    [w.maya, 'sample-studio', 'Polished evening look', 1],
  ];
  const fileStmts = [];
  if (files.backend !== 'none') {
    let n = 0;
    for (const [weddingId, name, title, visible] of photos) {
      const res = await env.ASSETS.fetch(new Request(`https://assets.invalid/sample/${name}.jpg`));
      if (!res.ok) continue;
      const buf = await res.arrayBuffer();
      const id = newId();
      const key = `weddings/${weddingId}/files/${id}.jpg`;
      if (!(await files.put(key, buf, 'image/jpeg')).ok) continue;
      fileStmts.push(
        stmt(
          `INSERT INTO files (id, wedding_id, kind, title, storage_key, content_type, size_bytes, client_visible, uploaded_by, created_at) VALUES (?, ?, 'photo', ?, ?, 'image/jpeg', ?, ?, ?, ?)`,
          id,
          weddingId,
          title,
          key,
          buf.byteLength,
          visible,
          admin,
          new Date(Date.now() - 60_000 * (photos.length - n++)).toISOString(),
        ),
      );
    }
    const guide = simplePdf('Bridal Services & Pricing Guide', [
      SAMPLE_NOTE,
      '',
      'Signature Bridal',
      'Luxe Bride',
      'A la carte services',
    ]);
    const guideId = newId();
    if ((await files.put(`studio/${guideId}.pdf`, guide, 'application/pdf')).ok) {
      fileStmts.push(
        stmt(
          `INSERT INTO files (id, wedding_id, kind, title, storage_key, content_type, size_bytes, client_visible, uploaded_by, created_at) VALUES (?, NULL, 'document', 'Bridal Services & Pricing Guide', ?, 'application/pdf', ?, 1, ?, ?)`,
          guideId,
          `studio/${guideId}.pdf`,
          guide.byteLength,
          admin,
          t,
        ),
      );
    }
    const agreement = simplePdf('Bridal Service Agreement', [
      SAMPLE_NOTE,
      '',
      'Client: Olivia Bennett (fictional)',
      'Wedding date: June 20, 2027',
      'Collection: Signature Bridal',
    ]);
    const agreementId = newId();
    const key = `weddings/${w.olivia}/agreements/${agreementId}.pdf`;
    if ((await files.put(key, agreement, 'application/pdf')).ok) {
      fileStmts.push(
        stmt(
          `INSERT INTO agreements (id, wedding_id, version, title, storage_key, sha256, size_bytes, status, created_by, created_at, sent_at) VALUES (?, ?, 1, 'Bridal Service Agreement', ?, ?, ?, 'sent', ?, ?, ?)`,
          agreementId,
          w.olivia,
          key,
          await sha256Hex(agreement),
          agreement.byteLength,
          admin,
          ago(2),
          ago(1),
        ),
      );
    }
  }

  const retainer = newId();
  await db.batch([
    ...fileStmts,
    stmt(
      `INSERT INTO files (id, wedding_id, kind, title, url, client_visible, uploaded_by, created_at) VALUES (?, ?, 'link', 'Leti Silva Beauty — bridal portfolio', 'https://letisilvabeauty.com/portfolio', 1, ?, ?)`,
      newId(),
      w.olivia,
      admin,
      ago(3),
    ),
    stmt(
      `INSERT INTO charges (id, wedding_id, kind, label, amount_cents, due_date, created_by, created_at) VALUES (?, ?, 'retainer', 'Retainer to reserve the date (25%)', 33750, '2026-11-01', ?, ?)`,
      retainer,
      w.olivia,
      admin,
      ago(20),
    ),
    stmt(
      `INSERT INTO charges (id, wedding_id, kind, label, amount_cents, due_date, created_by, created_at) VALUES (?, ?, 'balance', 'Remaining balance', 101250, '2027-06-06', ?, ?)`,
      newId(),
      w.olivia,
      admin,
      ago(20),
    ),
    stmt(
      `INSERT INTO charges (id, wedding_id, kind, label, amount_cents, due_date, created_by, created_at) VALUES (?, ?, 'retainer', 'Retainer to reserve the date (25%)', 25000, NULL, ?, ?)`,
      newId(),
      w.emma,
      admin,
      ago(5),
    ),
    stmt(
      `INSERT INTO receipts (id, wedding_id, charge_id, amount_cents, source, verified, method, note, received_on, created_by, created_at) VALUES (?, ?, ?, 33750, 'manual', 0, 'Venmo', 'Sample entry', '2026-10-28', ?, ?)`,
      newId(),
      w.olivia,
      retainer,
      admin,
      ago(19),
    ),
    stmt(
      `INSERT INTO invitations (id, wedding_id, email, token_hash, expires_at, accepted_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      newId(),
      w.olivia,
      SAMPLE_CLIENT,
      await sha256Hex(`seed-${newId()}`),
      ago(-7),
      ago(10),
      admin,
      ago(12),
    ),
  ]);
  // Sample inquiries (fictional), one in each useful state.
  const inq = async (fields: Record<string, string>, status: string, extra = '') => {
    const { inquiry } = await createInquiry(db, fields, 'website', null);
    await db.run(
      `UPDATE inquiries SET status = ?, received_at = ? ${extra} WHERE id = ?`,
      status,
      ago(fields.days ? Number(fields.days) : 1),
      inquiry.id,
    );
  };
  await inq(
    {
      fullName: 'Grace Lee',
      email: 'grace@example.com',
      phone: '555-0101',
      eventDate: '2027-09-12',
      venue: 'Wachusett Village Inn',
      city: 'Westminster',
      region: 'MA',
      bridalScope: 'Bride and bridal party',
      partySize: '4',
      styleNotes: 'Soft glam, glowy skin',
      days: '0',
    },
    'new',
  );
  await inq(
    {
      fullName: 'Ana Costa',
      email: 'ana@example.com',
      eventDate: '2027-07-03',
      venue: 'Quinta do Lago',
      city: 'Algarve',
      region: 'Portugal',
      bridalScope: 'Destination wedding',
      partySize: '3',
      days: '4',
    },
    'pending',
    `, pricing_sent_at = '${ago(4)}', followups_sent = 1, next_followup_at = '${ago(-3)}'`,
  );
  await inq(
    {
      fullName: 'Chloe Martin',
      email: 'chloe@example.com',
      eventDate: '2027-05-22',
      venue: 'Castle Hill Inn',
      city: 'Newport',
      region: 'RI',
      bridalScope: 'Bride only',
      days: '2',
    },
    'new',
  );
  for (const [k, v] of [
    ['pricing_local_url', 'https://letisilvabeauty.com/bridal'],
    ['pricing_destination_url', 'https://letisilvabeauty.com/bridal'],
    ['zoom_url', 'https://meet.google.com/'],
  ])
    await db.run('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)', k, v, t);
  return 'seeded';
}
