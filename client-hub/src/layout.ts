import { html, type Part, raw, type SafeHtml } from './html';
import type { AuthedCtx } from './http';
import { avatarImg } from './routes/account';

const ICONS: Record<string, string> = {
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="1.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
  chat: '<path d="M12 4c4.700 0 8.500 3.100 8.500 7s-3.800 7-8.500 7c-.900 0-1.800-.1-2.600-.3L5 19.500l1.200-3.400C4.600 14.800 3.500 13 3.500 11 3.500 7.100 7.300 4 12 4z"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15z"/><path d="M10 20.500a2 2 0 0 0 4 0"/>',
  inquiries: '<rect x="3" y="5.5" width="18" height="13" rx="1.5"/><path d="m3.5 7 8.5 6 8.5-6"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-5h4v5"/>',
  local:
    '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.700 6 6"/><path d="M16 5.2a3.200 3.200 0 0 1 0 5.600"/><path d="M17.500 14.300c2.100.700 3.500 2.700 3.500 5.200"/>',
  destination:
    '<rect x="3.500" y="5" width="17" height="15" rx="1.500"/><path d="M3.500 9.500h17"/><path d="M8 3v4"/><path d="M16 3v4"/>',
  payments:
    '<circle cx="12" cy="12" r="9"/><path d="M14.800 9.200c-.500-.900-1.500-1.400-2.800-1.400-1.700 0-2.900.900-2.900 2.100 0 3 5.900 1.300 5.900 4.200 0 1.200-1.300 2.100-3 2.100-1.400 0-2.500-.600-3-1.500"/><path d="M12 6v1.800"/><path d="M12 16.200V18"/>',
  analytics: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 17v-3"/><path d="M12 17v-6"/><path d="M15 17v-4"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M12 2.500v3"/><path d="M12 18.500v3"/><path d="M2.500 12h3"/><path d="M18.500 12h3"/><path d="m5.300 5.300 2.100 2.100"/><path d="m16.600 16.600 2.100 2.100"/><path d="m5.300 18.700 2.100-2.100"/><path d="m16.600 7.400 2.100-2.100"/>',
  wedding: '<path d="M12 20s-7-4.300-7-9.500A4 4 0 0 1 12 8a4 4 0 0 1 7 2.500C19 15.700 12 20 12 20z"/>',
  inspiration:
    '<rect x="3.500" y="4.500" width="17" height="15" rx="1.500"/><circle cx="9" cy="10" r="1.600"/><path d="m4 17 5-4.500 4 3.500 3-2.500 4 3.500"/>',
  agreement:
    '<path d="M6 3h9l4 4v14H6z"/><path d="M14.500 3v4.500H19"/><path d="M9 12h6"/><path d="M9 15.500h6"/>',
  profile: '<circle cx="12" cy="8.500" r="3.500"/><path d="M5 20c0-3.900 3.100-7 7-7s7 3.100 7 7"/>',
  more: '<circle cx="5.500" cy="12" r="1.300"/><circle cx="12" cy="12" r="1.300"/><circle cx="18.500" cy="12" r="1.300"/>',
  signout: '<path d="M10 4H5v16h5"/><path d="M14 8l4 4-4 4"/><path d="M18 12H9"/>',
  arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  pdf: '<path d="M6 3h9l4 4v14H6z"/><path d="M14.500 3v4.500H19"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1"/><path d="M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="m10 8.500 5.500 3.500-5.500 3.500z"/>',
};

export const icon = (name: string): SafeHtml =>
  raw(
    `<svg class="ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.400" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ''}</svg>`,
  );

// Confirmation messages are looked up by code, so nothing typed into a URL is ever shown.
const FLASH: Record<string, string> = {
  saved: 'Saved.',
  created: 'Wedding created. Review the details, then send her invitation when you are ready.',
  invited: 'Invitation sent to the bride’s email on file.',
  'invited-captured': 'Invitation recorded. Email sending is switched off here, so nothing left the portal.',
  'invite-failed': 'The invitation could not be emailed. Nothing was sent — please try again.',
  revoked: 'Invitation revoked. That link no longer works.',
  'access-off': 'Portal access switched off for this bride.',
  'access-on': 'Portal access restored.',
  uploaded: 'File added.',
  removed: 'Removed.',
  archived: 'Archived. She is hidden from your lists — find her any time in Settings → Archived brides.',
  restored: 'Restored. She is back in your lists.',
  deleted: 'Deleted permanently.',
  'agreement-added':
    'New agreement version saved as a draft. It is not visible to the bride until you send it.',
  'agreement-sent':
    'Sent. Her email has a link that opens her contract in her portal (it never expires). This version is now locked — any change means a new version or an amendment.',
  'agreement-void': 'Agreement withdrawn.',
  'bad-amount': 'Please enter an amount between $1 and what you still owe.',
  'pay-failed': 'We could not start a secure checkout just now. Nothing was charged — please try again.',
  'link-sent': 'Sent — her portal link is in her inbox (it never expires).',
  'agreement-on-file':
    'Saved as her signed contract. She can see and download it; nothing to sign. Use Amendments for any changes.',
  'deleted-photo': 'Removed.',
  paid: 'Thank you! Your payment went through — your receipt is on its way by email.',
  'paid-already': 'That payment is already complete — thank you!',
  'signed-pay': 'Signed — thank you! To secure your date, pay your deposit below with “Pay securely”.',
  'agreement-resent': 'Sent again — a fresh email with her link and a notification in her portal.',
  'bride-email-taken':
    'Not sent: that email address belongs to another active wedding or to a studio account. Check her email on the Wedding tab.',
  'provider-signed': 'Countersigned. The signed copy now carries both signatures.',
  'sign-needed': 'Type your full name and tick the consent box to sign.',
  signed: 'Signed. A copy is saved here for you to download at any time.',
  declined: 'Thank you — your comments were sent to Leticia. She will follow up with you.',
  'charge-added': 'Added to the payment schedule.',
  'receipt-added': 'Payment recorded — her balance and receipt are updated.',
  reset: 'Sample data restored.',
  'signed-out-all': 'All other sessions were signed out.',
  'bad-input': 'Please check the highlighted details and try again.',
  'bad-file':
    'That file could not be accepted. Use a JPG, PNG, WebP, GIF, MP4, MOV, WebM or PDF within the size limit.',
  'inquiry-added': 'Inquiry added. Nothing was emailed.',
  'inquiry-pricing': 'Pricing guide sent to the bride.',
  'inquiry-pricing-missing': 'Add your pricing guide links in Settings first.',
  'inquiry-declined': 'Inquiry declined. Your message was emailed to the bride.',
  'inquiry-booked':
    'Accepted. Her bride profile is ready. Review the details, then invite her when you are ready.',
  'inquiry-booked-invited': 'Accepted. Her bride profile is ready and her portal invitation was emailed.',
  'email-failed': 'The email could not be sent, so nothing was changed. Please try again.',
  'no-storage': 'File storage is not switched on yet, so uploads are unavailable.',
};

const LINK_LABELS = [
  'local pricing guide',
  'destination pricing guide',
  'Google Meet / booking',
  'follow-up days',
];
const knownLabels = (what: string) =>
  what
    .split(', ')
    .filter((w) => LINK_LABELS.includes(w))
    .join(', ');

export const flash = (code: string | null, what = ''): SafeHtml | '' => {
  const msg =
    code === 'bad-link' && knownLabels(what)
      ? `This didn’t look like a web link, so it wasn’t saved: ${knownLabels(what)}. Everything else was saved. Copy the link again from the address bar or the Share button and paste it in.`
      : code
        ? FLASH[code]
        : undefined;
  if (!msg) return '';
  const bad = [
    'bad-input',
    'bad-link',
    'bad-file',
    'invite-failed',
    'no-storage',
    'email-failed',
    'inquiry-pricing-missing',
  ].includes(code ?? '');
  return html`<p class="flash ${bad ? 'flash-bad' : ''}" role="status">${msg}</p>`;
};

export interface NavItem {
  key: string;
  href: string;
  label: string;
  short: string;
  icon: string;
}

const ADMIN_NAV: NavItem[] = [
  { key: 'dashboard', href: '/admin', label: 'Dashboard', short: 'Dashboard', icon: 'home' },
  { key: 'inquiries', href: '/admin/inquiries', label: 'Inquiries', short: 'Inquiries', icon: 'inquiries' },
  { key: 'local', href: '/admin/brides/local', label: 'Local Brides', short: 'Local', icon: 'local' },
  {
    key: 'destination',
    href: '/admin/brides/destination',
    label: 'Destination Brides',
    short: 'Destination',
    icon: 'destination',
  },
  { key: 'messages', href: '/admin/messages', label: 'Messages', short: 'Messages', icon: 'chat' },
  { key: 'payments', href: '/admin/payments', label: 'Payments', short: 'Payments', icon: 'payments' },
  { key: 'analytics', href: '/admin/analytics', label: 'Analytics', short: 'Analytics', icon: 'analytics' },
  { key: 'settings', href: '/admin/settings', label: 'Settings', short: 'Settings', icon: 'settings' },
];

// Leti Silva Academy (0007): the studio side and the student side.
const ACADEMY_NAV: NavItem[] = [
  { key: 'a-dashboard', href: '/academy', label: 'Dashboard', short: 'Dashboard', icon: 'home' },
  { key: 'a-people', href: '/academy/people', label: 'People', short: 'People', icon: 'local' },
  {
    key: 'a-content',
    href: '/academy/content',
    label: 'Courses & resources',
    short: 'Courses',
    icon: 'inspiration',
  },
  { key: 'a-inbox', href: '/academy/inbox', label: 'Inbox', short: 'Inbox', icon: 'inquiries' },
  {
    key: 'a-analytics',
    href: '/academy/analytics',
    label: 'Analytics',
    short: 'Analytics',
    icon: 'analytics',
  },
  { key: 'a-setup', href: '/academy/setup', label: 'Setup & emails', short: 'Setup', icon: 'settings' },
];
const LEARN_NAV: NavItem[] = [
  { key: 'l-modules', href: '/learn', label: 'Modules', short: 'Modules', icon: 'inspiration' },
  { key: 'l-todo', href: '/learn/todo', label: 'To-do', short: 'To-do', icon: 'agreement' },
  { key: 'l-checkins', href: '/learn/checkins', label: 'Check-ins', short: 'Check-ins', icon: 'wedding' },
  { key: 'l-ask', href: '/learn/ask', label: 'Ask Leticia', short: 'Ask', icon: 'chat' },
  { key: 'l-profile', href: '/learn/profile', label: 'My profile', short: 'Profile', icon: 'profile' },
];

const CLIENT_NAV: NavItem[] = [
  { key: 'wedding', href: '/my', label: 'My wedding', short: 'My wedding', icon: 'home' },
  {
    key: 'inspiration',
    href: '/my/inspiration',
    label: 'Photos & videos',
    short: 'Photos',
    icon: 'inspiration',
  },
  {
    key: 'agreement',
    href: '/my/agreement',
    label: 'Contracts & documents',
    short: 'Documents',
    icon: 'agreement',
  },
  {
    key: 'timeline',
    href: '/my/timeline',
    label: 'Wedding-day timeline',
    short: 'Timeline',
    icon: 'calendar',
  },
  { key: 'messages', href: '/my/messages', label: 'Messages', short: 'Messages', icon: 'chat' },
  { key: 'payments', href: '/my/payments', label: 'Payments', short: 'Payments', icon: 'payments' },
  { key: 'profile', href: '/my/profile', label: 'My profile', short: 'More', icon: 'profile' },
];

export interface ShellOpts {
  title: string;
  active: string;
  body: Part;
  /** Extra class on <body> (e.g. full-screen conversation layout). */
  bodyClass?: string;
  /** Which space this page belongs to: the bridal studio (default) or the Academy. */
  space?: 'academy' | 'learn';
}

export function shell(ctx: AuthedCtx, opts: ShellOpts): SafeHtml {
  const { user } = ctx.session;
  const admin = user.role === 'admin';
  const space = opts.space;
  const nav =
    space === 'academy' ? ACADEMY_NAV : space === 'learn' ? LEARN_NAV : admin ? ADMIN_NAV : CLIENT_NAV;
  const homeHref = space === 'academy' ? '/academy' : space === 'learn' ? '/learn' : admin ? '/admin' : '/my';
  const spaceName = space ? 'Leti Silva Academy' : 'The Bridal Atelier';
  // Phones show five destinations: Dashboard, Inquiries, Local, Destination and "More"
  // (Payments, Analytics, Settings, sign out).
  const tabs: NavItem[] = space
    ? nav.slice(0, 5)
    : admin
      ? [
          ...ADMIN_NAV.slice(0, 4),
          { key: 'more', href: '/admin/more', label: 'More', short: 'More', icon: 'more' },
        ]
      : CLIENT_NAV.filter((n) => n.key !== 'messages' && n.key !== 'timeline');
  const tabActive =
    admin && (opts.active === 'payments' || opts.active === 'analytics' || opts.active === 'settings')
      ? 'more'
      : opts.active;
  const csrf = ctx.session.csrf;
  const badges = ctx.session.badges ?? { messages: 0, alerts: 0 };

  const previewPanel = ctx.cfg.previewTools
    ? html`<div class="side-review">
        <p class="side-label">Design review</p>
        <p class="side-note">Explore both private experiences. Sample data only — nothing here reaches a real bride.</p>
        <form method="post" action="/preview/sign-in" class="persona">
          <input type="hidden" name="_csrf" value="${csrf}" />
          <button name="as" value="admin" class="${admin ? 'on' : ''}">Leti · Admin</button>
          <button name="as" value="client" class="${admin || space ? '' : 'on'}">Bride · Client</button>
          <button name="as" value="student" class="${space === 'learn' ? 'on' : ''}">Student · Academy</button>
        </form>
      </div>`
    : '';

  return html`<html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <meta name="robots" content="noindex, nofollow" />
      <meta name="theme-color" content="#231c17" />
      <title>${opts.title} · ${spaceName}</title>
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <link rel="stylesheet" href="/css/atelier.css?v=${ctx.cfg.commit}" />
      <script src="/js/atelier.js?v=${ctx.cfg.commit}" defer></script>
    </head>
    <body class="app ${opts.bodyClass ?? ''}" data-csrf="${csrf}" data-role="${user.role}" data-uid="${user.id}">
      <a class="skip" href="#content">Skip to content</a>
      <aside class="side" aria-label="Primary">
        <a class="brand" href="${homeHref}">
          <span class="brand-name">Leti Silva</span>
          <span class="brand-sub">Beauty</span>
          <span class="brand-tag">${space ? 'The Academy' : 'The Bridal Atelier'}</span>
        </a>
        <p class="side-label">${space === 'academy' ? 'Academy studio' : space === 'learn' ? 'Your learning' : admin ? 'Private studio' : 'Your bridal journey'}</p>
        <nav class="side-nav">
          ${nav.map(
            (n) =>
              html`<a href="${n.href}" class="${n.key === opts.active ? 'on' : ''}" ${n.key === opts.active ? raw('aria-current="page"') : ''}
                >${icon(n.icon)}<span>${n.label}</span></a
              >`,
          )}
        </nav>
        <div class="side-foot">
          ${previewPanel}
          <form method="post" action="/sign-out">
            <input type="hidden" name="_csrf" value="${csrf}" />
            <button class="side-out">${icon('signout')}<span>Sign out</span></button>
          </form>
        </div>
      </aside>
      <div class="main">
        <header class="top">
          <div class="top-left">
            <a class="top-title" href="${homeHref}" aria-label="Go to your dashboard">${spaceName} <span>/ Private portal</span></a>
            ${
              admin
                ? html`<nav class="space-switch" aria-label="Switch workspace"><a href="/admin" class="${space ? '' : 'on'}" ${space ? '' : raw('aria-current="true"')}>Bridal</a><a href="/academy" class="${space ? 'on' : ''}" ${space ? raw('aria-current="true"') : ''}>Academy</a></nav>`
                : ''
            }
          </div>
          <div class="top-right">
            ${ctx.cfg.env !== 'production' ? html`<span class="top-badge">Preview · sample data</span>` : ''}
            <span class="top-loc">Westborough, MA</span>
            <button type="button" class="top-icon top-help" data-tour-start aria-label="Show me around">?</button>
            <a class="top-icon ${opts.active === 'messages' ? 'on' : ''}" href="${space === 'academy' ? '/academy/inbox' : space === 'learn' ? '/learn/ask' : admin ? '/admin/messages' : '/my/messages'}" aria-label="Messages${badges.messages ? ` (${badges.messages} unread)` : ''}">${icon('chat')}${badges.messages ? html`<b class="badge">${badges.messages > 99 ? '99+' : badges.messages}</b>` : ''}</a>
            <a class="top-icon ${opts.active === 'notifications' ? 'on' : ''}" href="/notifications" aria-label="Notifications${badges.alerts ? ` (${badges.alerts} new)` : ''}">${icon('bell')}${badges.alerts ? html`<b class="badge">${badges.alerts > 99 ? '99+' : badges.alerts}</b>` : ''}</a>
            <a class="avatar-link" href="${admin ? '/admin/settings#profile-photo' : space === 'learn' ? '/learn/profile#profile-photo' : '/my/profile#profile-photo'}" aria-label="Your profile photo and settings">${avatarImg(user)}</a>
          </div>
        </header>
        <main class="content" id="content">
          ${flash(ctx.url.searchParams.get('m'), (ctx.url.searchParams.get('what') ?? '').slice(0, 120))} ${opts.body}
          <div class="skel-screen" aria-hidden="true">
            <span class="skel skel-eyebrow"></span>
            <span class="skel skel-title"></span>
            <span class="skel skel-hero"></span>
            <div class="skel-cards"><span class="skel skel-card"></span><span class="skel skel-card"></span><span class="skel skel-card"></span><span class="skel skel-card"></span></div>
            <span class="skel skel-line"></span><span class="skel skel-line skel-w82"></span><span class="skel skel-line skel-w64"></span>
          </div>
        </main>
        <footer class="foot">
          <span>Leti Silva Beauty</span><span>Private &amp; confidential</span>
          ${admin || space ? '' : html`<span>View only</span>`}
        </footer>
      </div>
      <button type="button" class="to-top" data-to-top aria-label="Back to top">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></svg>
      </button>
      <nav class="tabbar" aria-label="Primary" data-glass-tabs>
        <span class="lens" aria-hidden="true"></span>
        ${tabs.map(
          (n) =>
            html`<a href="${n.href}" class="${n.key === tabActive ? 'on' : ''}" ${n.key === tabActive ? raw('aria-current="page"') : ''}
              >${icon(n.icon)}<span>${n.short}</span></a
            >`,
        )}
      </nav>
    </body>
  </html>`;
}

/** Preview-only persona switch for phones, where the sidebar (and its switcher) is hidden. */
export function reviewCard(ctx: AuthedCtx): SafeHtml | '' {
  if (!ctx.cfg.previewTools) return '';
  const admin = ctx.session.user.role === 'admin';
  return html`<section class="card review-card">
    <p class="eyebrow">Design review · sample data</p>
    <p class="muted">Explore both private experiences. Nothing here reaches a real bride.</p>
    <form method="post" action="/preview/sign-in" class="persona persona-light">
      <button name="as" value="admin" class="${admin ? 'on' : ''}">Leti · Admin</button>
      <button name="as" value="client" class="${admin ? '' : 'on'}">Bride · Client</button>
      <button name="as" value="student">Student · Academy</button>
    </form>
  </section>`;
}

// ── Small shared pieces ───────────────────────────────────────────────────────
export const chip = (label: string, tone: '' | 'solid' | 'ok' | 'warn' | 'muted' | 'light' = '') =>
  html`<span class="chip ${tone ? `chip-${tone}` : ''}">${label}</span>`;

export const csrfField = (ctx: AuthedCtx) =>
  html`<input type="hidden" name="_csrf" value="${ctx.session.csrf}" />`;

/** Sign out, the way every app does it: a small button at the top of Settings/Profile
 *  and a full-width one at the bottom. */
export const signOutButton = (ctx: AuthedCtx, where: 'head' | 'block' = 'block') =>
  html`<form method="post" action="/sign-out" class="${where === 'head' ? 'signout-head' : 'signout-block'}">${csrfField(ctx)}<button class="${where === 'head' ? 'btn btn-line btn-xs' : 'btn-signout'}">${icon('signout')}<span>Sign out</span></button></form>`;

export const empty = (title: string, copy: string, action?: SafeHtml) =>
  html`<div class="empty">
    <p class="empty-title">${title}</p>
    <p>${copy}</p>
    ${action ?? ''}
  </div>`;

/** Label / value pairs, as in the approved "Her special day" panel. */
export const details = (pairs: [string, Part][]) =>
  html`<dl class="dl">
    ${pairs.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v || '—'}</dd></div>`)}
  </dl>`;
