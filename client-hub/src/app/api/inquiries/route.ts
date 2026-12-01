import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { serviceClient } from '@/lib/supabase/service';

/**
 * jpsilvadigital.com → Client Hub. The website's /api/inquiry function forwards each lead here,
 * server to server, after it has emailed JP. Authenticated by a shared secret (INTAKE_SECRET,
 * set on both Vercel projects). Inserts one inquiry row and nothing else.
 */
const CAPS = { name: 200, email: 160, phone: 40, business: 200, website_url: 300, services: 300, budget: 100, message: 5000 } as const;

function authorized(header: string | null) {
  const secret = process.env.INTAKE_SECRET;
  if (!secret || secret.length < 24 || !header?.startsWith('Bearer ')) return false;
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!authorized(request.headers.get('authorization'))) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  const db = serviceClient();
  if (!db) return NextResponse.json({ error: 'Not configured.' }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 64 * 1024) return NextResponse.json({ error: 'Too large.' }, { status: 413 });
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Bad JSON.' }, { status: 400 });
  }
  const row: Record<string, string> = {};
  for (const [k, cap] of Object.entries(CAPS)) {
    const v = body[k];
    row[k] = typeof v === 'string' ? v.trim().slice(0, cap) : '';
  }
  row.email = (row.email ?? '').toLowerCase();
  const source = body.source === 'planner' ? 'website-planner' : 'website';
  if (!row.name && !row.email) return NextResponse.json({ error: 'Empty inquiry.' }, { status: 400 });
  const { error } = await db.from('inquiries').insert({ ...row, source });
  if (error) return NextResponse.json({ error: 'Not saved.' }, { status: 500 });
  return NextResponse.json({ ok: true }, { status: 201 });
}
