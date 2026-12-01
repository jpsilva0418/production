// Sample Academy content for the preview only (fictional, clearly marked as samples).
// Never runs in production: it is called from the preview tools, which do not exist there.
import { type Db, newId, now } from '../db';
import { ensurePerson, timeline } from './crm';

export const SAMPLE_STUDENT = 'student@example.com';

export async function seedAcademy(db: Db): Promise<'seeded' | 'skipped'> {
  if (await db.first('SELECT 1 AS x FROM academy_items LIMIT 1')) return 'skipped';
  const t = now();
  // Sample student (a 'client' account with Academy access, and no wedding).
  let student = await db.first<{ id: string }>('SELECT id FROM users WHERE email = ?', SAMPLE_STUDENT);
  if (!student) {
    student = { id: newId() };
    await db.run(
      `INSERT INTO users (id, email, name, role, status, created_at) VALUES (?, ?, 'Sofia Student', 'client', 'active', ?)`,
      student.id,
      SAMPLE_STUDENT,
      t,
    );
  }
  await db.run(
    `INSERT INTO students (user_id, status, created_at, last_active_at) VALUES (?, 'active', ?, ?)
     ON CONFLICT (user_id) DO NOTHING`,
    student.id,
    t,
    t,
  );

  const items: [string, string, string, string, string | null, string][] = [
    [
      'course',
      'Sample · Global Glam',
      'Booking destination weddings',
      'How I went from local weddings to booking brides worldwide — branding, pricing, booking and the content that gets you found.',
      '/sample/sample-window.jpg',
      '#8c7257',
    ],
    [
      'course',
      'Sample · The Bridal Masterclass',
      'The full bridal look, start to finish',
      'Skin prep, long-wear base, lashes and the touch-up kit — the complete wedding-day routine.',
      '/sample/sample-mirror.jpg',
      '#b49a78',
    ],
    [
      'course',
      'Sample · Soft Glam Foundations',
      'Everyday glam that photographs well',
      'Light, texture and the five products that do most of the work.',
      '/sample/sample-details.jpg',
      '#a5856a',
    ],
    [
      'mini',
      'Sample · Content Creation',
      'Film your work on your phone',
      'Angles, light and a simple editing routine.',
      '/sample/sample-studio.jpg',
      '#6b5442',
    ],
    [
      'mini',
      'Sample · ShopMy Training',
      'Earn from the products you already use',
      'Set up your shop and link it in every post.',
      '/sample/sample-bouquet.jpg',
      '#7a5a3c',
    ],
    [
      'resource',
      'Sample · Price Guide Template',
      'The customizable template',
      'Drag and drop your own images and pricing to make it yours.',
      null,
      '#c7b39a',
    ],
    [
      'resource',
      'Sample · 150 Hooks for Makeup Artists',
      'Openers that stop the scroll',
      '150 ready-to-use hooks for reels and TikToks.',
      null,
      '#a07b55',
    ],
    [
      'resource',
      'Sample · Terms & Conditions',
      'The wording I use with my brides',
      'Payments, deposits, cancellations and travel.',
      null,
      '#4a3a2e',
    ],
  ];
  const ids: string[] = [];
  for (const [i, [kind, title, subtitle, description, cover, color]] of items.entries()) {
    const id = newId();
    ids.push(id);
    await db.run(
      `INSERT INTO academy_items (id, kind, title, subtitle, description, cover_static, color, position, published, created_at, updated_at,
         file_name, file_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      id,
      kind,
      title,
      subtitle,
      description,
      cover,
      color,
      i,
      t,
      t,
      kind === 'resource' ? `${title.replace('Sample · ', '')}.pdf` : null,
      kind === 'resource' ? (title.includes('Terms') ? 'word' : 'pdf') : null,
    );
  }

  // To-do template.
  const sections: [string, string, string, [string, string, number | null][]][] = [
    [
      'Month one',
      'Your Instagram, cleaned up',
      'Getting your foundations right. Most of this is a one-off tidy-up.',
      [
        ['Update your Instagram bio', 'Say who you are, where you work and how to book.', null],
        ['Clear out your highlights', 'Anything over a year old comes down.', null],
        ['Watch Global Glam', 'Start here — it frames everything else.', 0],
      ],
    ],
    [
      'Month one',
      'Watch these, in this order',
      '',
      [
        ['The Bridal Masterclass', 'The full bridal look, start to finish.', 1],
        ['Content Creation', 'Film your work on your phone.', 3],
      ],
    ],
    [
      'Month two',
      'Every week, all month',
      'Your foundations are in. Now sharpen your content.',
      [
        ['Post five pieces of content a week', 'Consistency is what starts paying you back.', null],
        ['Put a call to action on every post', 'Ask for something every time.', null],
      ],
    ],
  ];
  for (const [si, [period, title, subtitle, todos]] of sections.entries()) {
    const sid = newId();
    await db.run(
      'INSERT INTO academy_todo_sections (id, period, title, subtitle, position) VALUES (?, ?, ?, ?, ?)',
      sid,
      period,
      title,
      subtitle,
      si,
    );
    for (const [ti, [tt, body, link]] of todos.entries())
      await db.run(
        'INSERT INTO academy_todo_items (id, section_id, title, body, item_id, position) VALUES (?, ?, ?, ?, ?, ?)',
        newId(),
        sid,
        tt,
        body,
        link === null ? null : (ids[link] ?? null),
        ti,
      );
  }

  const questions = [
    'What wins or progress have you made since your last check-in?',
    'What were your top 3 priorities, and did you complete them?',
    'What piece of content performed best, and why do you think it worked?',
    'Did you receive any inquiries or bookings?',
    'What challenges have you faced since your last check-in?',
    'Is there anything else you would like to share or get guidance on?',
  ];
  for (const [i, q] of questions.entries())
    await db.run(
      'INSERT INTO academy_checkin_questions (id, prompt, position) VALUES (?, ?, ?)',
      newId(),
      q,
      i,
    );

  const faq: [string, string, string][] = [
    [
      'Content',
      'I am posting more, but my views keep dropping. What am I doing wrong?',
      'Sample answer: look at your first three seconds before anything else.',
    ],
    [
      'Content',
      'What should I actually be posting each week?',
      'Sample answer: two results, two process, one personal.',
    ],
    [
      'Bookings & inquiries',
      'They go quiet the moment I send my pricing. What do I say?',
      'Sample answer: follow up once with something useful, not a "just checking in".',
    ],
    [
      'Pricing',
      'If I pitch myself to a bride, do I still charge my full rate?',
      'Sample answer: yes — pitch the value, not a discount.',
    ],
    ['Instagram', 'What should my highlights actually have in them?', ''],
    ['Time & headspace', 'How do I fit this around a job, or kids, or both?', ''],
  ];
  for (const [i, [cat, q, a]] of faq.entries())
    await db.run(
      'INSERT INTO academy_faq (id, category, question, answer, position) VALUES (?, ?, ?, ?, ?)',
      newId(),
      cat,
      q,
      a,
      i,
    );

  await db.run(
    `INSERT INTO academy_products (id, title, description, price_cents, created_at) VALUES (?, 'Sample · Full Academy access', 'Every course, mini training and resource.', 49700, ?)`,
    newId(),
    t,
  );
  // A little history so the sample student and analytics are not empty.
  await db.run(
    `INSERT INTO academy_progress (user_id, item_id, max_position, duration, finished_at, last_seen_at) VALUES (?, ?, 600, 600, ?, ?)`,
    student.id,
    ids[0],
    t,
    t,
  );
  for (const kind of ['view', 'play', 'q25', 'q50', 'q75', 'q100', 'complete'])
    await db.run(
      'INSERT INTO academy_events (user_id, item_id, kind, at) VALUES (?, ?, ?, ?)',
      student.id,
      ids[0],
      kind,
      t,
    );
  // CRM profiles: the sample student, and two sample leads at different points.
  const sofia = await ensurePerson(db, {
    email: SAMPLE_STUDENT,
    name: 'Sofia Student',
    userId: student.id,
    stage: 'active',
    source: 'Sample',
  });
  await timeline(db, sofia.id, 'access', 'Access granted (sample)');
  const lead = await ensurePerson(db, {
    email: 'lead@example.com',
    name: 'Lena Lead',
    phone: '(508) 555-0100',
    stage: 'lead',
    source: 'Sample · Interest form',
    interest: 'Bridal Masterclass',
  });
  await timeline(db, lead.id, 'inquiry', 'Inquired (sample)', 'Bridal Masterclass');
  await ensurePerson(db, {
    email: 'checkout@example.com',
    name: 'Carla Checkout',
    stage: 'checkout',
    source: 'Sample · Join now',
  });
  return 'seeded';
}
