-- Service catalog: the packages JP sells and the checklist items that become contract
-- scope. Prices are DEFAULTS — every agreement can override them per client. The agreement
-- stores a snapshot of what was chosen, and its text is frozen when sent, so editing the
-- catalog later never changes a contract that already went out. JP-only: clients cannot
-- read the catalog.

create table public.catalog_packages (
  key           text primary key check (key ~ '^[a-z0-9_]{2,40}$'),
  name          text not null,
  unit          text not null check (unit in ('one_time', 'monthly')),
  price_cents   bigint check (price_cents is null or price_cents >= 0),  -- null = priced per client
  description   text not null default '',
  sort          int not null default 100,
  active        boolean not null default true
);

create table public.catalog_items (
  key           text primary key check (key ~ '^[a-z0-9_]{2,60}$'),
  package_key   text not null references public.catalog_packages (key) on update cascade,
  label         text not null,                 -- what JP sees next to the checkbox
  contract_text text not null,                 -- the sentence the contract prints
  included      boolean not null default true, -- true = covered by the package price
  price_cents   bigint check (price_cents is null or price_cents >= 0),  -- add-on default; null = quote
  unit          text not null default 'one_time' check (unit in ('one_time', 'monthly')),
  default_on    boolean not null default false, -- pre-ticked when the package is chosen
  sort          int not null default 100,
  active        boolean not null default true
);

alter table public.catalog_packages enable row level security;
alter table public.catalog_items    enable row level security;
create policy admin_all on public.catalog_packages for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy admin_all on public.catalog_items    for all to authenticated using (app.is_admin()) with check (app.is_admin());
grant select, insert, update, delete on public.catalog_packages, public.catalog_items to authenticated;

insert into public.catalog_packages (key, name, unit, price_cents, description, sort) values
  ('website',    'Website',          'one_time', 80000, 'Custom responsive website, designed and built from the approved preview.', 10),
  ('automation', 'Basic Automation', 'one_time', 50000, 'Lead capture and follow-up automations so no inquiry is missed.', 20),
  ('care',       'Care Plan',        'monthly',  2500,  'Hosting plus up to 3 edits a month.', 30),
  ('marketing',  'Marketing',        'monthly',  null,  'Ongoing ads, SEO and social — priced per client.', 40),
  ('extras',     'Add-ons',          'one_time', null,  'Optional extras, each priced separately.', 50);

insert into public.catalog_items (key, package_key, label, contract_text, included, price_cents, unit, default_on, sort) values
  -- Website — included in the $800
  ('web_home_about',  'website', 'Home + About',                 'logo-led Home and About sections',                                                            true, null, 'one_time', true,  10),
  ('web_services',    'website', 'Services page',                'a Services page describing Client''s offerings',                                              true, null, 'one_time', true,  20),
  ('web_contact',     'website', 'Contact / inquiry form',       'a contact/inquiry form that delivers submissions to Client''s email',                         true, null, 'one_time', true,  30),
  ('web_mobile',      'website', 'Mobile-friendly design',       'responsive design for phones, tablets and desktop',                                           true, null, 'one_time', true,  40),
  ('web_seo',         'website', 'Basic on-page SEO',            'basic on-page SEO (page titles, descriptions, headings, image text and a sitemap)',            true, null, 'one_time', true,  50),
  ('web_domain',      'website', 'Domain connection',            'initial client-domain connection when authorized access is available',                        true, null, 'one_time', true,  60),
  ('web_booking',     'website', 'Link to booking system',       'a link to Client''s existing booking system',                                                 true, null, 'one_time', false, 70),
  ('web_portfolio',   'website', 'Portfolio / gallery',          'a Portfolio/gallery page using Client-supplied images',                                       true, null, 'one_time', false, 80),
  ('web_reviews',     'website', 'Reviews page',                 'a Reviews page (genuine reviews only)',                                                       true, null, 'one_time', false, 90),
  ('web_social',      'website', 'Social media links',           'links to Client''s social media profiles',                                                    true, null, 'one_time', true,  100),
  ('web_gbp',         'website', 'Google Business Profile help', 'initial Google Business Profile setup assistance if requested, subject to client access and Google approval', true, null, 'one_time', false, 110),
  ('web_analytics',   'website', 'Analytics + Search Console',   'Google Analytics and Google Search Console setup',                                            true, null, 'one_time', false, 120),
  ('web_privacy',     'website', 'Privacy policy page',          'a basic privacy policy page based on Client-confirmed practices',                             true, null, 'one_time', false, 130),
  -- Basic Automation — included in the $500
  ('auto_reply',      'automation', 'Instant auto-reply',        'an instant automatic reply to every new inquiry',                                             true, null, 'one_time', true,  10),
  ('auto_alert',      'automation', 'New-lead alerts',           'new-inquiry alerts to Client''s email with every form detail',                               true, null, 'one_time', true,  20),
  ('auto_followup',   'automation', 'Follow-up sequence',        'a follow-up sequence of up to 3 messages to leads who have not replied',                      true, null, 'one_time', true,  30),
  ('auto_log',        'automation', 'Lead log',                  'every inquiry logged to a shared spreadsheet or CRM',                                         true, null, 'one_time', true,  40),
  ('auto_review',     'automation', 'Review requests',           'an automated review request after a completed job or appointment',                           true, null, 'one_time', false, 50),
  ('auto_reminders',  'automation', 'Appointment reminders',     'appointment confirmation and reminder messages',                                              true, null, 'one_time', false, 60),
  ('auto_missed_call','automation', 'Missed-call text-back',     'a missed-call text-back message (third-party phone/text fees are paid by Client)',            false, null, 'one_time', false, 70),
  -- Care Plan — included in the $25/month
  ('care_hosting',    'care', 'Hosting + SSL',                   'website hosting and SSL certificate',                                                         true, null, 'monthly', true, 10),
  ('care_edits',      'care', '3 edits per month',               'up to 3 content edits per month (text, photos, hours, prices); unused edits do not roll over', true, null, 'monthly', true, 20),
  ('care_monitor',    'care', 'Updates, monitoring, backups',    'security updates, uptime monitoring and backups',                                             true, null, 'monthly', true, 30),
  -- Marketing — monthly, priced per client; ad spend is always paid by Client
  ('mkt_google_ads',  'marketing', 'Google Ads management',      'Google Ads campaign setup and monthly management (ad spend paid directly by Client)',          false, null, 'monthly', false, 10),
  ('mkt_meta_ads',    'marketing', 'Facebook/Instagram ads',     'Facebook and Instagram ad setup and monthly management (ad spend paid directly by Client)',   false, null, 'monthly', false, 20),
  ('mkt_seo',         'marketing', 'Monthly SEO',                'ongoing monthly SEO work and a monthly summary (no ranking or lead guarantees)',              false, null, 'monthly', false, 30),
  ('mkt_social',      'marketing', 'Social media posting',       'social media content and posting on an agreed schedule',                                      false, null, 'monthly', false, 40),
  -- Add-ons
  ('add_page',        'extras', 'Extra page',                    'an additional website page',                                                                  false, null, 'one_time', false, 10),
  ('add_blog',        'extras', 'Blog setup + starter posts',    'blog structure and agreed starter content',                                                   false, null, 'one_time', false, 20),
  ('add_copy',        'extras', 'Copywriting',                   'website copywriting based on a Client interview',                                             false, null, 'one_time', false, 30),
  ('add_logo',        'extras', 'Logo design',                   'logo design with two rounds of revisions',                                                    false, null, 'one_time', false, 40),
  ('add_email',       'extras', 'Business email setup',          'business email setup on Client''s domain (provider fees paid by Client)',                    false, null, 'one_time', false, 50),
  ('add_migration',   'extras', 'Move existing site',            'migration of agreed content from Client''s existing website',                                false, null, 'one_time', false, 60);
