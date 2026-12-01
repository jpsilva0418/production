// A real receipt for every payment: a one-page PDF the bride (and Leti) can open, save
// or print, also attached to the payment email.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import type { Db } from './db';
import { longDate, money } from './format';
import { balanceLeft, ledgerFor } from './model';

const ascii = (s: string) =>
  s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E]/g, '');

export async function receiptPdf(db: Db, receiptId: string, weddingId: string): Promise<Uint8Array | null> {
  const r = await db.first<{
    id: string;
    amount_cents: number;
    source: string;
    method: string;
    provider_ref: string | null;
    received_on: string;
    label: string | null;
    bride_name: string;
    bride_email: string;
    wedding_date: string | null;
    quote_cents: number | null;
  }>(
    `SELECT r.id, r.amount_cents, r.source, r.method, r.provider_ref, r.received_on, c.label,
            w.bride_name, w.bride_email, w.wedding_date, w.quote_cents
       FROM receipts r JOIN weddings w ON w.id = r.wedding_id LEFT JOIN charges c ON c.id = r.charge_id
      WHERE r.id = ? AND r.wedding_id = ? AND r.voided_at IS NULL`,
    receiptId,
    weddingId,
  );
  if (!r) return null;
  const l = await ledgerFor(db, weddingId);
  const doc = await PDFDocument.create();
  doc.setTitle(`Receipt ${r.id.slice(0, 8).toUpperCase()}`);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const italic = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const ink = rgb(0.137, 0.11, 0.09);
  const bronze = rgb(0.549, 0.447, 0.341);
  const W = 612;
  const M = 72;
  const pg = doc.addPage([W, 792]);
  let y = 720;
  const center = (t: string, size: number, font = serif, color = ink) =>
    pg.drawText(ascii(t), { x: (W - font.widthOfTextAtSize(ascii(t), size)) / 2, y, size, font, color });
  center('Leti Silva Beauty', 24, italic);
  y -= 18;
  center('THE BRIDAL ATELIER', 8, serif, bronze);
  y -= 46;
  center('Payment Receipt', 18, bold);
  y -= 40;
  const line = (label: string, value: string) => {
    pg.drawText(ascii(label), { x: M, y, size: 10, font: bold, color: bronze });
    pg.drawText(ascii(value), { x: M + 140, y, size: 11, font: serif, color: ink });
    y -= 20;
  };
  line('Receipt no.', r.id.slice(0, 8).toUpperCase());
  line('Date paid', longDate(r.received_on));
  line('Received from', `${r.bride_name} (${r.bride_email})`);
  if (r.wedding_date) line('Wedding date', longDate(r.wedding_date));
  line('For', r.label || 'Bridal services');
  line('Paid by', r.source === 'stripe' ? 'Card (Stripe)' : r.method || 'Recorded by Leti Silva Beauty');
  if (r.provider_ref) line('Reference', r.provider_ref);
  y -= 8;
  pg.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: bronze });
  y -= 30;
  pg.drawText('Amount paid', { x: M, y, size: 13, font: bold, color: ink });
  const amt = ascii(money(r.amount_cents));
  pg.drawText(amt, {
    x: W - M - bold.widthOfTextAtSize(amt, 16),
    y: y - 2,
    size: 16,
    font: bold,
    color: ink,
  });
  y -= 26;
  const left = ascii(`Remaining balance: ${money(balanceLeft(l, r.quote_cents))}`);
  pg.drawText(left, {
    x: W - M - serif.widthOfTextAtSize(left, 11),
    y,
    size: 11,
    font: serif,
    color: bronze,
  });
  y -= 60;
  center('Thank you!', 14, italic);
  y -= 18;
  center('Leti Silva Beauty · bridal@letisilvabeauty.com · letisilvabeauty.com', 9, serif, bronze);
  return doc.save();
}
