/**
 * SITE COPY — the single copy source for every page. Bridal-first, from the facts in
 * src/consts.ts. Rule: no invented numbers, credentials, prices, reviews or locations;
 * where a fact is unknown the copy stays neutral.
 */
import { SITE, TEL, SMS, ext } from '../consts';
export { SITE, TEL, SMS, ext };

export const HERO = {
  eyebrow: ['Bridal', 'Wedding parties', 'Massachusetts'],
  lines: ['Wedding hair,', 'made to last'],
  italic: 'the whole day.',
  sub: 'Bridal and hair artistry by Kassandra — for the bride and everyone getting ready with her. Now booking brides.',
  cta: 'Bridal inquiry',
  ctaHref: SITE.bridal,
  salon: 'Book in-salon',
  salonHref: SITE.booking,
  cue: 'Meet Kass',
} as const;

/** HOME introduction, the Suite direction (founder-approved, Dec 2026). Every fact is from her own
 *  "Meet your hairstylist" post; the sentences around them are a draft until Kass sends her own
 *  About Me — replace the text here and nothing else changes. */
export const INTRO = {
  eyebrow: 'About Kass',
  kicker: 'Meet your hairstylist',
  heading: ['Hi, I’m', 'Kass.'],
  /** Rewritten Dec 2026 at JP's request: more elegant, search-friendly, no "yapper" line.
   *  DRAFT in Kass's voice. Dec 21 2026: she asked to add 12 years in the salon, 9 years of weddings and her passion for making women feel beautiful (her own words, by DM). */
  lead: 'A Massachusetts bridal hairstylist, a follower of Christ, a wife and a mama.',
  sentences: [
    'I have been doing hair in the salon for 12 years and weddings for 9, and I am truly passionate about making women feel beautiful. I specialize in bridal hair, lived-in color and hand-tied extensions, and on the wedding morning I care for the bride and her party from the first pin to the final veil, so every look is polished, lasting and still unmistakably you.',
    'Hair that feels like you, on the days that matter most.',
  ],
  values: ['Bridal', 'Extensions', 'Color'],
  caption: 'Kassandra · Sass by Kass',
} as const;

/** The footer verse (founder request, Dec 2026). PLACEHOLDER: Kass's card says "Follower of
 *  Christ" but names no verse, so Proverbs 31:25 (NIV) stands in until she chooses her own. */
export const VERSE = { text: 'She is clothed with strength and dignity; she can laugh at the days to come.', ref: 'Proverbs 31:25' };

/** Her coffee order, exactly as on her "Meet your hairstylist" post. No longer shown: the footer
 *  verse took its place (Dec 2026). Kept here so it can return in one line. */
export const COFFEE = 'Iced decaf oatmilk · 1 pump sugar · 2 pumps almond · 2 pumps coconut ;)';

/** The two destinations — the homepage's primary choice, directly under her introduction. */
export const PATHS = [
  {
    key: 'bridal',
    kicker: 'Weddings',
    title: 'Bridal Inquiry',
    body: 'Wedding-morning hair for the bride, her party and her family — see the work, the makeup artists Kass recommends, and send a bridal inquiry.',
    cta: 'Bridal inquiry',
    href: '/bridal-inquiry', // Dec 2026: goes straight to her HoneyBook form (Bridal Services stays in the menu)
    plate: 'bride-veil',
    alt: 'A bride with a low, soft updo and a veil in the wind',
  },
  {
    key: 'salon',
    kicker: 'In the salon',
    title: 'In-Salon Services',
    body: 'Hand-tied extensions, dimensional color and styling. Choose a service and a time on her GlossGenius booking page.',
    cta: 'Book in-salon',
    href: SITE.booking,
    plate: 'balayage-back',
    alt: 'Blonde lived-in color seen from behind, soft waves',
  },
] as const;

export const SECTION_LABELS = {
  paths: 'Two ways to book',
  portfolio: 'Bridal portfolio',
  reviews: 'Reviews',
  follow: 'Follow along',
} as const;

export const WORK = {
  heading: ['Her brides,', 'her work.'],
  line: 'Real weddings, real mornings, real light. Swipe through a few favorites, or open the full portfolio.',
  all: 'Open the portfolio',
} as const;

/** Verified client reviews ONLY — quote, first name, and where it came from (e.g. "Google",
 *  "Instagram DM, shared with permission"). None have been supplied yet: until there is at
 *  least one, the home teaser and /reviews show an honest empty state. */
/** REVIEWS — Kass's own selection, sent by DM (handoff 02-Client-Messages, IMG_1019–1022).
 *  Word for word as written, including the reviewers' own spelling and punctuation. No names,
 *  stars, dates or platforms were given, so none are shown. Paragraph breaks follow the originals.
 *  Before launch: confirm with Kass that each reviewer is happy to be published. */
export const REVIEWS: { title: string; body: string[] }[] = [
  {
    title: 'Highly Recommend!',
    body: [
      'Kass did the hair for my wedding party in September and I could not have had a better experience!! I followed her on Instagram and liked her work so I reached out. She was so easy to work, very communicative, with and reasonably priced. I had a few changes to the number of services I needed very last minute and she was so reassuring and truly pulled through.',
      'All the girls looked fabulous and were so happy with their hair. She exceeded expectations. Kass is very talented and amazing at what she does. 10/10 would use her again!! We love you Kass!!',
    ],
  },
  {
    title: 'Amazing Experience',
    body: [
      'Kass and her team were absolutely incredible. I had 5 people total for both hair and make up (myself, my mother, moh, bridesmaid, and MIL). We had a 2 bedroom suite at a hotel and Kass made both bedrooms work so that there was still common space to relax and hang out. Everyone’s hair lasted well over 12 hours. The make up was chef’s kiss. I asked for an elevated neutral style and had really random pictures for both hair and make up. She worked with me at my trial to hone in on exactly what I wanted and made sure I knew what lip product to get so that I looked flawless all night. On the day of she scheduled me enough time to eat lunch and still finish my look early. The make up wasn’t thick, cakey, and matched my skin tone perfectly. Even my photographer commented on how great everything turned out. The whole team’s professionalism was next level, but they are also extremely personable making the day fun!',
    ],
  },
  {
    title: 'Would definitely recommend!',
    body: [
      'Kass did my hair and my bridesmaids hair for my wedding and I could not recommend her more! I had an early morning wedding and she got all of us ready ahead of schedule. Everyone’s hair came out perfect and stayed all night! I did a lot of dancing and my updo kept perfectly throughout. Kass is extremely professional and listens. You can tell she cares a lot about what she does and wants you to be happy with her work. I was a bit indecisive with what I wanted and she adjusted my hair in different ways until it was just right. Would 100% recommend.',
    ],
  },
  {
    title: 'Hire Hire Hire',
    body: [
      'Kassandra was such an incredible pick for Hair on our wedding day. She did 9 people’s hair and got us AHEAD of schedule. You read that right... ahead. Kassandra made sure to make everyone feel so special and beautiful. She spent time with each of my bridesmaids to make sure they were happy and satisfied with their hair before moving on to the next person. As the bride I couldn’t have picked a better match. She made me feel as though we’ve been friends for years and I FULLY trusted her to make me look the best. The value is unmatched and I truly cannot recommend Kassandra enough. Huge thank you to you Kassandra, for helping all of the people I love most feel the absolute best.',
    ],
  },
];

/** Home "kind words": one exact sentence from each review (founder asked for a slightly longer
 *  home page, Dec 2026). Each quote must appear word for word in its review; the build fails if not. */
export const HOME_QUOTES: { quote: string; from: string }[] = [
  { quote: 'All the girls looked fabulous and were so happy with their hair.', from: 'Highly Recommend!' },
  { quote: 'Everyone’s hair lasted well over 12 hours.', from: 'Amazing Experience' },
  { quote: 'I did a lot of dancing and my updo kept perfectly throughout.', from: 'Would definitely recommend!' },
  { quote: 'She did 9 people’s hair and got us AHEAD of schedule.', from: 'Hire Hire Hire' },
];
for (const q of HOME_QUOTES) {
  const r = REVIEWS.find((x) => x.title === q.from);
  if (!r || !r.body.some((p) => p.includes(q.quote))) throw new Error(`HOME_QUOTES: "${q.quote}" is not verbatim in "${q.from}"`);
}

export const REVIEWS_EMPTY = {
  heading: 'Kind words, word for word.',
  body: 'Reviews from Kass’s brides and salon clients will be published here exactly as they were written, with their permission.',
} as const;

export const BAND = { caption: `${SITE.name} <b>&middot;</b> ${SITE.tagline}` } as const;

export const FINAL = {
  eyebrow: 'Ready when you are',
  heading: 'Two ways to book with Kass.',
  body: 'Getting married? Start with a bridal inquiry. Booking for yourself? Choose a salon time online.',
  bridal: { label: 'Bridal inquiry', href: SITE.bridal, note: 'Weddings and bridal parties' },
  salon: { label: 'Book in-salon', href: SITE.booking, note: 'Extensions, color, styling' },
} as const;

export const FOLLOW = {
  heading: SITE.instagram.handle,
  body: 'New brides, before-and-afters and the occasional yap — follow along on Instagram.',
  cta: 'Follow on Instagram',
  href: SITE.instagram.url,
  tiles: ['bride-mother', 'glam-blonde', 'autumn-embrace'] as const,
} as const;

export const FOOTER = {
  line: 'Bridal and hair artistry by Kassandra — wedding hair, hand-tied extensions and dimensional color in Massachusetts.',
} as const;

/** Supplied media (docs/MEDIA.md). Every file here is the client's own.
 *  BRANDING-SHOOT SLOTS: `portrait` and `portrait2` are the About photographs. When her
 *  professional shoot arrives, replace src/assets/plates/kass-portrait.jpg and kass-laptop.jpg
 *  with the new files (same names, any size ≥ 1200px tall, portrait) — no code changes. */
export const MEDIA = {
  heroFilm: { webm: '/media/reel-bride.webm', mp4: '/media/reel-bride.mp4', poster: '/media/reel-bride.jpg', alt: 'A bride in a sleek half-up style, getting ready', ratio: '9/16' },
  cineFilm: { webm: '/media/cine-film.webm', mp4: '/media/cine-film.mp4', poster: '/media/cine-film.jpg', alt: 'Long, dark glam waves swept to one side', ratio: '9/16' },
  reelBlonde: { webm: '/media/reel-blonde.webm', mp4: '/media/reel-blonde.mp4', poster: '/media/reel-blonde.jpg', alt: 'Blonde lived-in color reveal with face-framing layers', ratio: '9/16' },
  reelBrunette: { webm: '/media/hero-film.webm', mp4: '/media/hero-film.mp4', poster: '/media/hero-film.jpg', alt: 'Brunette dimensional color: foils, then the reveal', ratio: '9/16' },
  /* second batch (Dec 2026, scripts/media/import-bridal-best.sh) */
  fittingFilm: { webm: '/media/fitting-film.webm', mp4: '/media/fitting-film.mp4', poster: '/media/fitting-film.jpg', alt: 'A bride in a strapless gown and black gloves, textured high updo, turning to show the back', ratio: '3/4' },
  reelBun: { webm: '/media/reel-bun.webm', mp4: '/media/reel-bun.mp4', poster: '/media/reel-bun.jpg', alt: 'A blonde textured high bun with face-framing curls, from the front and in profile', ratio: '4/5' },
  reelLowBun: { webm: '/media/reel-lowbun.webm', mp4: '/media/reel-lowbun.mp4', poster: '/media/reel-lowbun.jpg', alt: 'A sleek, textured low bun being finished, seen from behind', ratio: '4/5' },
  reelWaves: { webm: '/media/reel-waves.webm', mp4: '/media/reel-waves.mp4', poster: '/media/reel-waves.jpg', alt: 'Blonde glam waves with a deep side part', ratio: '4/5' },
  plates: {
    portrait: 'kass-portrait',
    portrait2: 'kass-laptop',
  },
} as const;

export interface Film { webm: string; mp4: string; poster: string; alt: string; ratio: string }

export type WorkItem =
  | { kind: 'photo'; plate: string; alt: string; span?: 'tall' | 'wide' | 'big' }
  | { kind: 'film'; film: Film; span?: 'tall' | 'wide' | 'big' };

/** Portfolio groups — bridal first. To add her new wedding photos: drop the file into
 *  src/assets/plates and add one line to the right group. */
export const PORTFOLIO: { id: string; title: string; line: string; items: WorkItem[] }[] = [
  {
    id: 'bridal', title: 'Bridal', line: 'Polished, timeless and built to last from the first look to the last dance.',
    items: [
      { kind: 'photo', plate: 'gown-seated', alt: 'A bride seated in a strapless gown with a black bow and gloves, soft high updo with loose tendrils', span: 'big' },
      { kind: 'photo', plate: 'bw-updo', alt: 'Black-and-white portrait of a bride with a sculpted high updo', span: 'big' },
      { kind: 'photo', plate: 'bride-veil', alt: 'A bride with a low, soft updo and a veil in the wind' },
      { kind: 'film', film: MEDIA.heroFilm, span: 'tall' },
      { kind: 'photo', plate: 'bouquet-bride', alt: 'A blonde bride holding her bouquet, soft low updo with face-framing pieces' },
      { kind: 'photo', plate: 'autumn-lookback', alt: 'A bride in a beaded gown looking back, polished waves' },
      { kind: 'film', film: MEDIA.fittingFilm, span: 'tall' },
      { kind: 'photo', plate: 'veil-kiss', alt: 'A bride and groom kiss; her hair in a sleek low updo under a long veil' },
      { kind: 'photo', plate: 'autumn-embrace', alt: 'A bride with a sleek low bun, autumn light' },
      { kind: 'photo', plate: 'first-dance', alt: 'The first dance under a white tent' },
      { kind: 'photo', plate: 'holiday-street', alt: 'A bride in a ballgown outside a hotel dressed in red holiday florals, hair in an updo' },
    ],
  },
  {
    id: 'updos', title: 'Updos', line: 'Buns, twists and texture, up close.',
    items: [
      { kind: 'photo', plate: 'blonde-bun', alt: 'A blonde textured high bun with loose curls, in profile' },
      { kind: 'film', film: MEDIA.reelBun, span: 'tall' },
      { kind: 'photo', plate: 'dark-updo', alt: 'A dark, textured twisted updo with one curled tendril, from behind' },
      { kind: 'film', film: MEDIA.reelLowBun, span: 'tall' },
    ],
  },
  {
    id: 'getting-ready', title: 'Getting ready', line: 'The morning of: the bride, her mother, her party — everyone camera-ready on time.',
    items: [
      { kind: 'photo', plate: 'bride-mother', alt: 'A bride and her mother getting ready, soft updos', span: 'wide' },
      { kind: 'photo', plate: 'soft-waves-robe', alt: 'A bride in her robe on the wedding morning, soft waves framing her face' },
      { kind: 'photo', plate: 'prosecco', alt: 'A bride and bridesmaids getting ready, slicked ponytails and buns' },
      { kind: 'photo', plate: 'bridesmaids', alt: 'A bride and six bridesmaids in pale yellow', span: 'wide' },
    ],
  },
  {
    id: 'occasions', title: 'Occasions', line: 'Engagement shoots and nights worth dressing up for.',
    items: [
      { kind: 'photo', plate: 'boat', alt: 'A couple on a boat; her hair in a soft half-up style', span: 'big' },
      { kind: 'film', film: MEDIA.cineFilm, span: 'tall' },
      { kind: 'film', film: MEDIA.reelWaves, span: 'tall' },
    ],
  },
  {
    id: 'salon', title: 'In the salon', line: 'Lived-in blondes, dimensional brunettes and hand-tied extensions.',
    items: [
      { kind: 'photo', plate: 'glam-blonde', alt: 'Bright blonde glam waves with a deep side part', span: 'big' },
      { kind: 'film', film: MEDIA.reelBrunette, span: 'tall' },
      { kind: 'photo', plate: 'balayage-back', alt: 'Blonde lived-in color seen from behind, soft waves' },
      { kind: 'film', film: MEDIA.reelBlonde, span: 'tall' },
      { kind: 'photo', plate: 'brunette-dimension', alt: 'Dark brunette lob with fine caramel highlights' },
    ],
  },
];

/** The home page's swipeable bridal selection. */
export const FEATURED: WorkItem[] = [
  { kind: 'photo', plate: 'bride-veil', alt: 'A bride with a low, soft updo and a veil in the wind' },
  { kind: 'film', film: MEDIA.heroFilm },
  { kind: 'photo', plate: 'gown-seated', alt: 'A bride seated in a strapless gown with a black bow and gloves, soft high updo with loose tendrils' },
  { kind: 'photo', plate: 'bouquet-bride', alt: 'A blonde bride holding her bouquet, soft low updo with face-framing pieces' },
  { kind: 'photo', plate: 'bride-mother', alt: 'A bride and her mother getting ready, soft updos' },
  { kind: 'film', film: MEDIA.fittingFilm },
  { kind: 'photo', plate: 'bw-updo', alt: 'Black-and-white portrait of a bride with a sculpted high updo' },
  { kind: 'photo', plate: 'veil-kiss', alt: 'A bride and groom kiss; her hair in a sleek low updo under a long veil' },
  { kind: 'photo', plate: 'autumn-lookback', alt: 'A bride in a beaded gown looking back, polished waves' },
  { kind: 'photo', plate: 'dark-updo', alt: 'A dark, textured twisted updo with one curled tendril, from behind' },
];

/** Her own "Need makeup recommendations?" board (bridal reference brochure), as native text.
 *  Handles are transcribed from the board. One is corrected: the board reads "@LETISILVABAUTY",
 *  but her Instagram shows the account as @letisilvabeauty. `verified` = the handle was seen on a
 *  source other than the board; the rest are exactly as Kass wrote them and should be confirmed
 *  with her before launch. */
export const MAKEUP: { group: string; artists: { handle: string; verified?: boolean }[] }[] = [
  { group: 'Soft glam', artists: [{ handle: 'letisilvabeauty', verified: true }, { handle: 'chelseaelizabethbeauty' }, { handle: 'brushedbyjulia' }, { handle: 'jill_aesthetics_' }] },
  { group: 'Full glam', artists: [{ handle: 'amaribeautyandbrows' }, { handle: 'gabriellacorricelli' }, { handle: 'beauty_by_mariachristina' }] },
  { group: 'Airbrush', artists: [{ handle: 'makeupnikki' }] },
];
export const igUrl = (h: string) => `https://www.instagram.com/${h}/`;

/** The bridal inquiry page's introduction — Kass's own "Ready to book?" words from her brochure,
 *  adapted only where the brochure says "email me": on the site, the form IS that message. */
export const READY = {
  label: 'Bridal Inquiry',
  heading: 'Ready to book?',
  body: 'Amazing! Just tell me about your day and which package you’d like below. When you send your inquiry it comes straight to me, and I’ll reply by email to confirm availability, send your contract and let you know how to send your deposit.',
  qHeading: 'More questions?',
  qBody: 'Please feel free to add any further questions in the form — I would be happy to answer them.',
  note: 'Sending the form is an inquiry, not a confirmed booking — no payment is taken here.',
} as const;
