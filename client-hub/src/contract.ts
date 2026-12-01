// Fills Leti's own Bridal Services Agreement (templates/bridal-services-agreement.pdf)
// with a bride's details. The wording of the agreement is never changed: answers are
// written onto the blank lines of page 1, exactly where Leti would type them.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import template from '../templates/bridal-services-agreement.pdf';
import { longDate, money } from './format';
import type { Wedding } from './model';

/** Where each blank line sits on page 1 (PDF points, measured from the template). */
const FIELDS = {
  brideName: { x: 120.4, xEnd: 254.9, yMax: 314.2, label: 'Bride’s name' },
  phone: { x: 128.1, xEnd: 250.9, yMax: 334.5, label: 'Phone number' },
  email: { x: 124.3, xEnd: 258.8, yMax: 354.7, label: 'Email address' },
  weddingDate: { x: 125.7, xEnd: 260.2, yMax: 375.0, label: 'Wedding date' },
  venue: { x: 131.3, xEnd: 236.6, yMax: 395.2, label: 'Wedding venue' },
  gettingReady: { x: 166.8, xEnd: 260.4, yMax: 415.5, label: 'Getting ready location' },
  services: { x: 392.8, xEnd: 539.0, yMax: 314.2, label: 'Services reserved' },
  services2: { x: 306.0, xEnd: 539.9, yMax: 334.5, label: 'Services reserved (2nd line)' },
  deposit: { x: 387.6, xEnd: 539.6, yMax: 354.7, label: 'Deposit amount' },
  total: { x: 387.5, xEnd: 539.6, yMax: 375.0, label: 'Total / due date' },
  artists: { x: 434.2, xEnd: 539.4, yMax: 395.2, label: 'Additional artists required' },
  readyBy: { x: 381.7, xEnd: 498.7, yMax: 415.5, label: 'Ready by time' },
} as const;

export type ContractField = keyof typeof FIELDS;
export const CONTRACT_FIELDS = Object.entries(FIELDS).map(([key, f]) => ({
  key: key as ContractField,
  label: f.label,
}));
export type ContractValues = Partial<Record<ContractField, string>>;

const PAGE_HEIGHT = 792;

/** The balance is due five calendar days before the wedding (agreement, "Payment"). */
export function balanceDueDate(weddingDate: string | null): string | null {
  if (!weddingDate || !/^\d{4}-\d{2}-\d{2}$/.test(weddingDate)) return null;
  const d = new Date(`${weddingDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 5);
  return d.toISOString().slice(0, 10);
}

/** Everything the bride's profile already knows. Leti can change any of it before saving. */
export function prefill(w: Wedding): ContractValues {
  const due = balanceDueDate(w.wedding_date);
  const services = [
    w.collection,
    w.party_size > 1 ? `bride + ${w.party_size - 1}` : w.collection ? '' : 'Bride only',
  ]
    .filter(Boolean)
    .join(', ');
  return {
    brideName: w.bride_name,
    phone: w.phone,
    email: w.bride_email,
    weddingDate: w.wedding_date ? longDate(w.wedding_date) : '',
    venue: [w.venue, w.location].filter(Boolean).join(', '),
    gettingReady: w.getting_ready,
    services,
    deposit: w.quote_cents !== null ? `${money(Math.round(w.quote_cents * 0.25))} (25%, non-refundable)` : '',
    total: w.quote_cents !== null ? `${money(w.quote_cents)}${due ? ` / due ${longDate(due)}` : ''}` : '',
    readyBy: w.ready_by,
  };
}

/** Returns a new PDF: Leti's agreement with the answers written on page 1. */
export async function fillContract(values: ContractValues): Promise<ArrayBuffer> {
  const doc = await PDFDocument.load(template);
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const page = doc.getPage(0);
  for (const [key, f] of Object.entries(FIELDS) as [ContractField, (typeof FIELDS)[ContractField]][]) {
    // Only characters the standard PDF font can draw (it has no emoji or CJK glyphs).
    const text = (values[key] ?? '').replace(/[^\x20-\x7E -ÿ‘’“”–—•]/g, '').trim();
    if (!text) continue;
    const width = f.xEnd - f.x - 2;
    let size = 10;
    while (size > 6 && font.widthOfTextAtSize(text, size) > width) size -= 0.5;
    let drawn = text;
    while (drawn.length > 1 && font.widthOfTextAtSize(drawn, size) > width) drawn = `${drawn.slice(0, -2)}…`;
    page.drawText(drawn, {
      x: f.x + 1,
      y: PAGE_HEIGHT - f.yMax + 12.5,
      size,
      font,
      color: rgb(0.14, 0.11, 0.09),
    });
  }
  doc.setTitle('Bridal Services Agreement');
  doc.setProducer('Leti Silva Beauty · The Bridal Atelier');
  const bytes = await doc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** An amendment to a signed agreement: Leti's own words, on one clean, branded page
 *  (more pages if it runs long). It is signed in the portal exactly like the agreement. */
export async function amendmentPdf(o: {
  number: number;
  brideName: string;
  weddingDate: string | null;
  originalTitle: string;
  originalSigned: string | null;
  text: string;
}): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const serifBold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const serifItalic = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const ink = rgb(0.137, 0.11, 0.09);
  const bronze = rgb(0.549, 0.447, 0.341);
  const W = 612;
  const H = 792;
  const M = 72;
  let pg = doc.addPage([W, H]);
  let y = H - M;
  const center = (t: string, size: number, font = serif, color = ink) => {
    pg.drawText(t, { x: (W - font.widthOfTextAtSize(t, size)) / 2, y, size, font, color });
  };
  center('Leti Silva Beauty', 22, serifItalic);
  y -= 18;
  center('THE BRIDAL ATELIER', 8, serif, bronze);
  y -= 40;
  center(`Amendment No. ${o.number}`, 18, serifBold);
  y -= 20;
  center(`to the ${o.originalTitle}`, 11, serifItalic, bronze);
  y -= 36;
  const line = (label: string, value: string) => {
    pg.drawText(label, { x: M, y, size: 10, font: serifBold, color: bronze });
    pg.drawText(value, { x: M + 120, y, size: 11, font: serif, color: ink });
    y -= 18;
  };
  line('Bride', o.brideName);
  if (o.weddingDate) line('Wedding date', longDate(o.weddingDate));
  if (o.originalSigned) line('Agreement signed', longDate(o.originalSigned.slice(0, 10)));
  line('Amendment date', longDate(new Date().toISOString().slice(0, 10)));
  y -= 10;
  pg.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: bronze });
  y -= 26;
  const size = 11.5;
  const lead = 16;
  const wrap = (para: string) => {
    const words = para.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let cur = '';
    for (const word of words) {
      const next = cur ? `${cur} ${word}` : word;
      if (serif.widthOfTextAtSize(next, size) > W - 2 * M && cur) {
        lines.push(cur);
        cur = word;
      } else cur = next;
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  };
  // Standard fonts only cover basic Latin: replace anything else (emoji, curly quotes) safely.
  const safe = (t: string) =>
    t
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, '-')
      .replace(/…/g, '...')
      .replace(/[^\x20-\x7E -ÿ\n]/g, '');
  for (const para of safe(o.text).split(/\n/)) {
    for (const l of wrap(para)) {
      if (y < M + 120) {
        pg = doc.addPage([W, H]);
        y = H - M;
      }
      pg.drawText(l, { x: M, y, size, font: serif, color: ink });
      y -= lead;
    }
    y -= 6;
  }
  y -= 14;
  const closing = wrap(
    'All other terms of the agreement remain unchanged and in full effect. This amendment becomes part of the agreement once signed by the bride in her private portal.',
  );
  for (const l of closing) {
    pg.drawText(l, { x: M, y, size: 10, font: serifItalic, color: bronze });
    y -= 14;
  }
  return (await doc.save()).buffer as ArrayBuffer;
}

export interface SignatureLine {
  role: string;
  name: string;
  email: string;
  signedAt: string;
}

/** The signed copy: the exact document, followed by a signature page listing who signed,
 *  when, and the fingerprint of the document they signed. The stored file is never
 *  changed — this page is added when the copy is downloaded. */
export async function withSignaturePage(
  original: ArrayBuffer,
  o: { title: string; version: number; sha256: string; lines: SignatureLine[] },
): Promise<ArrayBuffer> {
  const doc = await PDFDocument.load(original);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const italic = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const ink = rgb(0.137, 0.11, 0.09);
  const bronze = rgb(0.549, 0.447, 0.341);
  const W = 612;
  const H = 792;
  const M = 72;
  const pg = doc.addPage([W, H]);
  let y = H - M;
  const ascii = (t: string) => t.replace(/[^\x20-\x7E -ÿ]/g, '');
  const center = (t: string, size: number, font = serif, color = ink) => {
    const s = ascii(t);
    pg.drawText(s, { x: (W - font.widthOfTextAtSize(s, size)) / 2, y, size, font, color });
  };
  center('Leti Silva Beauty', 20, italic);
  y -= 16;
  center('THE BRIDAL ATELIER', 8, serif, bronze);
  y -= 40;
  center('Signatures', 18, bold);
  y -= 18;
  center(`${o.title} - Version ${o.version}`, 11, italic, bronze);
  y -= 40;
  const when = (iso: string) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      dateStyle: 'long',
      timeStyle: 'short',
    }).format(new Date(iso));
  for (const l of o.lines) {
    pg.drawText(ascii(l.role.toUpperCase()), { x: M, y, size: 9, font: serif, color: bronze });
    y -= 30;
    pg.drawText(ascii(l.name), { x: M, y, size: 22, font: italic, color: ink });
    y -= 8;
    pg.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: bronze });
    y -= 16;
    pg.drawText(ascii(`${l.name} - ${l.email}`), { x: M, y, size: 10, font: serif, color: ink });
    y -= 14;
    pg.drawText(ascii(`Signed electronically on ${when(l.signedAt)} (Eastern)`), {
      x: M,
      y,
      size: 10,
      font: serif,
      color: ink,
    });
    y -= 40;
  }
  if (o.lines.length < 2) {
    pg.drawText('Awaiting the second signature.', { x: M, y, size: 10, font: italic, color: bronze });
    y -= 30;
  }
  const fp = `Document fingerprint (SHA-256): ${o.sha256}`;
  pg.drawText(fp.slice(0, 64), { x: M, y: M + 26, size: 8, font: serif, color: bronze });
  pg.drawText(fp.slice(64), { x: M, y: M + 14, size: 8, font: serif, color: bronze });
  return (await doc.save()).buffer as ArrayBuffer;
}
