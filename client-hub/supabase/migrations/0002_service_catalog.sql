-- Service catalog: the packages JP sells and the checklist items that become contract
-- scope. Prices are DEFAULTS — every agreement can override them per client. The agreement
-- stores a snapshot of what was chosen, and its text is frozen when sent, so editing the
-- catalog later never changes a contract that already went out. JP-only: clients cannot
-- read the catalog.

create table public.catalog_packages (
  key           text primary key check (key ~ '^[a-z0-9_]{2,40}$'),
  name          text not null,
  -- A package can have a one-time price, a monthly price, or both (ads: setup + management).
  -- null = priced per client.
  setup_cents   bigint check (setup_cents is null or setup_cents >= 0),
  monthly_cents bigint check (monthly_cents is null or monthly_cents >= 0),
  -- A bundle replaces the packages it combines (Ads Duo replaces Meta Ads + Google Ads).
  replaces      text[] not null default '{}',
  -- Minimum number of paid months for the monthly part (0 = month to month).
  min_months    int not null default 0 check (min_months between 0 and 24),
  -- Which checklist families this package opens in the builder (items.package_key values).
  unlocks       text[] not null default '{}',
  -- The scope sentence the contract prints for the package itself (may be '').
  contract_text text not null default '',
  -- Social/ads packages form a 2-question grid: what (posting/ads/both) × who makes the
  -- content (finished = Client sends it ready / edit = JP edits Client's content).
  grid_service  text check (grid_service in ('posting', 'ads', 'both')),
  grid_content  text check (grid_content in ('finished', 'edit')),
  description   text not null default '',
  sort          int not null default 100,
  active        boolean not null default true
);

create table public.catalog_items (
  key           text primary key check (key ~ '^[a-z0-9_]{2,60}$'),
  -- The checklist family this item belongs to; packages open families via `unlocks`
  -- (e.g. both Posting + Ads packages open 'social' and 'meta_ads').
  package_key   text not null check (package_key ~ '^[a-z0-9_]{2,40}$'),
  label         text not null,                 -- what JP sees next to the checkbox
  contract_text text not null,                 -- the sentence the contract prints
  included      boolean not null default true, -- true = covered by the package price
  price_cents   bigint check (price_cents is null or price_cents >= 0),  -- add-on default; null = quote
  unit          text not null default 'one_time' check (unit in ('one_time', 'monthly')),
  default_on    boolean not null default false, -- pre-ticked when the package is chosen
  -- Items sharing a choice_group are alternatives: exactly one is picked (e.g. who makes
  -- the social content). null = an ordinary independent checkbox.
  choice_group  text check (choice_group is null or choice_group ~ '^[a-z0-9_]{2,40}$'),
  -- Third-party shoots: the price is OPTIONAL in the builder. Entered → part of the contract
  -- total. Left blank → quoted later through a portal change order. JP decides per client.
  quote_later   boolean not null default false,
  -- A choice group that only applies when another item is ticked (shoot cadence applies
  -- only when a hired crew films the social content).
  requires_item text,
  sort          int not null default 100,
  active        boolean not null default true
);

alter table public.catalog_packages enable row level security;
alter table public.catalog_items    enable row level security;
create policy admin_all on public.catalog_packages for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy admin_all on public.catalog_items    for all to authenticated using (app.is_admin()) with check (app.is_admin());
grant select, insert, update, delete on public.catalog_packages, public.catalog_items to authenticated;

-- Prices: JP 2026-12-01. Growth grid: posting $300/$600, ads $900/$1,200, both $1,100/$1,500.
insert into public.catalog_packages
  (key, name, setup_cents, monthly_cents, replaces, min_months, unlocks, grid_service, grid_content, contract_text, description, sort) values
  ('website',    'Website',                 80000,  null,   '{}', 0, '{website}',            null, null, '', 'Custom responsive website, designed and built from the approved preview.', 10),
  ('automation', 'Basic Automation',        50000,  null,   '{}', 0, '{automation}',         null, null, '', 'Lead capture and follow-up automations so no inquiry is missed.', 20),
  ('care',       'Care Plan',               null,   2500,   '{}', 0, '{care}',               null, null, '', 'Hosting plus up to 3 edits a month.', 30),
  ('post_finished', 'Posting — Client sends finished content', 25000, 30000, '{}', 3, '{social}', 'posting', 'finished',
     'posting Client-supplied finished photos and videos to Instagram and Facebook, up to 3 posts per week (about 12 a month), with captions, hashtags, scheduling and a monthly report',
     'Client sends ready-to-post content; JP posts it.', 40),
  ('post_edit',  'Posting — JP edits the content', 25000, 60000, '{}', 3, '{social}', 'posting', 'edit',
     'editing Client-supplied photos and footage into up to 8 short videos a month and posting to Instagram and Facebook, up to 3 posts per week (about 12 a month), with captions, hashtags, scheduling and a monthly report',
     'Client sends raw photos/footage; JP edits and posts.', 41),
  ('ads_finished', 'Ads — Client sends finished content', 50000, 90000, '{}', 3, '{meta_ads}', 'ads', 'finished',
     'Meta (Facebook and Instagram) advertising using Client-supplied finished ad images and videos',
     'Meta ads run from ready-made content. Ad spend paid by Client.', 50),
  ('ads_edit',   'Ads — JP edits the content', 50000, 120000, '{}', 3, '{meta_ads}', 'ads', 'edit',
     'Meta (Facebook and Instagram) advertising, including editing Client-supplied photos and footage into up to 4 new ad creatives a month',
     'Meta ads with JP making the ad creatives. Ad spend paid by Client.', 51),
  ('both_finished', 'Posting + Ads — Client sends finished content', 50000, 110000, '{post_finished,ads_finished}', 3, '{social,meta_ads}', 'both', 'finished',
     'posting Client-supplied finished photos and videos to Instagram and Facebook, up to 3 posts per week (about 12 a month), and Meta advertising using the same content, with captions, hashtags, scheduling and one combined monthly report',
     'Saves $100/month versus buying both.', 60),
  ('both_edit',  'Posting + Ads — JP edits the content', 50000, 150000, '{post_edit,ads_edit}', 3, '{social,meta_ads}', 'both', 'edit',
     'editing Client-supplied photos and footage into up to 8 short videos a month, posting to Instagram and Facebook up to 3 times per week (about 12 posts a month), and Meta advertising with up to 4 new ad creatives a month from the same material, with one combined monthly report',
     'Saves $300/month versus buying both.', 61),
  ('google_ads', 'Google Ads (on its own)', 50000, 90000, '{}', 3, '{google_ads}', null, null, '', 'Google Search ads without Meta. Ad spend paid by Client.', 70),
  ('marketing',  'SEO',                     null,   null,   '{}', 0, '{marketing}',          null, null, '', 'Ongoing SEO — priced per client.', 80),
  ('extras',     'Add-ons',                 null,   null,   '{}', 0, '{extras}',             null, null, '', 'Optional extras, each priced separately.', 90);

insert into public.catalog_items (key, package_key, label, contract_text, included, price_cents, unit, default_on, sort, choice_group) values
  -- Website — included in the $800
  ('web_home_about',  'website', 'Home + About',                 'logo-led Home and About sections',                                                            true, null, 'one_time', true,  10, null),
  ('web_services',    'website', 'Services page',                'a Services page describing Client''s offerings',                                              true, null, 'one_time', true,  20, null),
  ('web_contact',     'website', 'Contact / inquiry form',       'a contact/inquiry form that delivers submissions to Client''s email',                         true, null, 'one_time', true,  30, null),
  ('web_mobile',      'website', 'Mobile-friendly design',       'responsive design for phones, tablets and desktop',                                           true, null, 'one_time', true,  40, null),
  ('web_seo',         'website', 'Basic on-page SEO',            'basic on-page SEO (page titles, descriptions, headings, image text and a sitemap)',            true, null, 'one_time', true,  50, null),
  ('web_domain',      'website', 'Domain connection',            'initial client-domain connection when authorized access is available',                        true, null, 'one_time', true,  60, null),
  ('web_booking',     'website', 'Link to booking system',       'a link to Client''s existing booking system',                                                 true, null, 'one_time', false, 70, null),
  ('web_portfolio',   'website', 'Portfolio / gallery',          'a Portfolio/gallery page using Client-supplied images',                                       true, null, 'one_time', false, 80, null),
  ('web_reviews',     'website', 'Reviews page',                 'a Reviews page (genuine reviews only)',                                                       true, null, 'one_time', false, 90, null),
  ('web_social',      'website', 'Social media links',           'links to Client''s social media profiles',                                                    true, null, 'one_time', true,  100, null),
  ('web_gbp',         'website', 'Google Business Profile help', 'initial Google Business Profile setup assistance if requested, subject to client access and Google approval', true, null, 'one_time', false, 110, null),
  ('web_analytics',   'website', 'Analytics + Search Console',   'Google Analytics and Google Search Console setup',                                            true, null, 'one_time', false, 120, null),
  ('web_privacy',     'website', 'Privacy policy page',          'a basic privacy policy page based on Client-confirmed practices',                             true, null, 'one_time', false, 130, null),
  -- Basic Automation — included in the $500
  ('auto_reply',      'automation', 'Instant auto-reply',        'an instant automatic reply to every new inquiry',                                             true, null, 'one_time', true,  10, null),
  ('auto_alert',      'automation', 'New-lead alerts',           'new-inquiry alerts to Client''s email with every form detail',                               true, null, 'one_time', true,  20, null),
  ('auto_followup',   'automation', 'Follow-up sequence',        'a follow-up sequence of up to 3 messages to leads who have not replied',                      true, null, 'one_time', true,  30, null),
  ('auto_log',        'automation', 'Lead log',                  'every inquiry logged to a shared spreadsheet or CRM',                                         true, null, 'one_time', true,  40, null),
  ('auto_review',     'automation', 'Review requests',           'an automated review request after a completed job or appointment',                           true, null, 'one_time', false, 50, null),
  ('auto_reminders',  'automation', 'Appointment reminders',     'appointment confirmation and reminder messages',                                              true, null, 'one_time', false, 60, null),
  ('auto_missed_call','automation', 'Missed-call text-back',     'a missed-call text-back message (third-party phone/text fees are paid by Client)',            false, null, 'one_time', false, 70, null),
  -- Care Plan — included in the $25/month
  ('care_hosting',    'care', 'Hosting + SSL',                   'website hosting and SSL certificate',                                                         true, null, 'monthly', true, 10, null),
  ('care_edits',      'care', '3 edits per month',               'up to 3 content edits per month (text, photos, hours, prices); unused edits do not roll over', true, null, 'monthly', true, 20, null),
  ('care_monitor',    'care', 'Updates, monitoring, backups',    'security updates, uptime monitoring and backups',                                             true, null, 'monthly', true, 30, null),
  -- Meta Ads — setup ($500) + management ($900/month)
  ('meta_tracking',   'meta_ads', 'Pixel + conversion tracking', 'Meta Pixel and conversion tracking setup on Client''s website',                             true, null, 'one_time', true, 10, null),
  ('meta_setup',      'meta_ads', 'Campaign setup',              'Meta (Facebook and Instagram) campaign setup: objective, audiences and budget plan', true, null, 'one_time', true, 20, null),
  ('meta_manage',     'meta_ads', 'Monthly management',          'monthly Meta campaign management: monitoring, optimization, audience and creative testing', true, null, 'monthly', true, 30, null),
  ('meta_report',     'meta_ads', 'Monthly report',              'a monthly Meta ads performance summary',                                                       true, null, 'monthly', true, 40, null),
  -- Google added to a Meta ads package (+$300 setup, +$600/month — JP 2026-12-01)
  ('ads_google_setup','meta_ads', 'Add Google Ads: setup',      'Google Ads keyword research, conversion tracking and Search campaign setup',                 false, 30000, 'one_time', false, 60, null),
  ('ads_google_manage','meta_ads','Add Google Ads: monthly',    'monthly Google Ads management alongside Meta, reported together',                              false, 60000, 'monthly', false, 61, null),
  -- Google Ads on its own — setup ($500) + management ($900/month)
  ('google_tracking', 'google_ads', 'Conversion tracking',       'Google Ads conversion tracking setup on Client''s website',                                   true, null, 'one_time', true, 10, null),
  ('google_setup',    'google_ads', 'Keyword research + campaign setup', 'Google Ads keyword research and Search campaign setup: ad groups, ads, extensions and budget plan', true, null, 'one_time', true, 20, null),
  ('google_manage',   'google_ads', 'Monthly management',        'monthly Google Ads management: bids, keywords, negative keywords, ad testing and optimization', true, null, 'monthly', true, 30, null),
  ('google_report',   'google_ads', 'Monthly report',            'a monthly Google Ads performance summary',                                                     true, null, 'monthly', true, 40, null),
  ('google_lsa',      'google_ads', 'Local Services Ads',        'Google Local Services Ads profile setup and management, subject to Google verification',       false, null, 'monthly', false, 50, null),
  -- Marketing — monthly, priced per client
  ('mkt_seo',         'marketing', 'Monthly SEO',                'ongoing monthly SEO work and a monthly summary (no ranking or lead guarantees)',              false, null, 'monthly', false, 30, null),
  -- Add-ons
  ('add_blog',        'extras', 'Blog setup + starter posts',    'blog structure and agreed starter content',                                                   false, null, 'one_time', false, 20, null),
  ('add_email',       'extras', 'Business email setup',          'business email setup on Client''s domain (provider fees paid by Client)',                    false, null, 'one_time', false, 50, null),
  ('add_migration',   'extras', 'Move existing site',            'migration of agreed content from Client''s existing website',                                false, null, 'one_time', false, 60, null),
  -- Website — options beyond the base (recommended defaults, 2026-12-01; JP to confirm)
  ('web_pages_note',  'website', 'Up to 5 pages',               'up to 5 website pages',                                                                        true,  null,  'one_time', true,  5,  null),
  ('web_extra_page',  'website', 'Extra page (each)',           'an additional website page beyond the included 5',                                             false, 10000, 'one_time', false, 140, null),
  -- Website text: no extra charge either way, but the contract must say who provides it (JP, 2026-12-01)
  ('web_copy_client', 'website', 'Client provides the text',    'Client supplies the website text (bio, services, details), which Designer formats and lightly edits', true, null, 'one_time', true,  150, 'web_copy'),
  ('web_copy_jp',     'website', 'JP writes the text',          'Designer writes the website text from information and a bio supplied by Client, for Client''s approval', true, null, 'one_time', false, 151, 'web_copy'),
  -- Photos: pick one (JP, 2026-12-01). A shoot uses a hired photographer, quoted per job.
  ('web_photos_client','website','Client''s own photos',       'website imagery from photos supplied by Client',                                               true,  null,  'one_time', true,  160, 'web_photos'),
  ('web_photos_stock', 'website','Stock photos chosen by JP',  'licensed or free-to-use stock imagery selected by Designer and approved by Client',              true,  null,  'one_time', false, 161, 'web_photos'),
  ('web_photos_shoot', 'website','Professional photo/video shoot (quoted later)', 'a professional photo and/or video shoot arranged by Designer with a third-party photographer or videographer, on the terms in Photo & Video Production', false, null, 'one_time', false, 162, 'web_photos'),
  ('web_logo',        'website', 'Logo design',                 'logo design with two rounds of revisions',                                                     false, 20000, 'one_time', false, 170, null),
  -- Domain: pick one (JP, 2026-12-01). Registered for Client = actual registrar cost, added on top.
  ('web_domain_has',  'website', 'Client already has a domain', 'connection of the domain Client already owns',                                                 true,  null,  'one_time', true,  65, 'web_domain_src'),
  ('web_domain_buy',  'website', 'JP registers the domain (cost added)', 'registration of a new domain in Client''s name for its first year, charged at the registrar''s cost; renewals are paid by Client', false, null, 'one_time', false, 66, 'web_domain_src'),
  -- Delivery (JP, 2026-12-01): preview in 2–3 weeks after signing + deposit; rush 7 days +$200.
  ('web_rush',        'website', 'Rush: 7-day delivery',        'rush delivery: a ready-for-approval preview within 7 calendar days after signing, deposit and receipt of complete materials', false, 20000, 'one_time', false, 200, null),
  ('web_language',    'website', 'Second language (each)',      'a second-language version of the site from Client-approved translations',                      false, 30000, 'one_time', false, 180, null),
  ('web_booking_embed','website','Embedded booking widget',     'Client''s booking widget embedded on the site',                                                false, 10000, 'one_time', false, 190, null),
  ('web_store',       'website', 'Online store',                'an online store (products, cart and checkout) as specified in writing',                         false, 120000,'one_time', false, 210, null),
  -- Social posting add-ons (any package that unlocks 'social')
  ('soc_tiktok',      'social', 'TikTok',                       'posting to TikTok',                                                                            false, 10000, 'monthly', false, 20, null),
  ('soc_linkedin',    'social', 'LinkedIn',                     'posting to LinkedIn',                                                                          false, 10000, 'monthly', false, 30, null),
  ('soc_youtube',     'social', 'YouTube Shorts',               'posting to YouTube Shorts',                                                                    false, 10000, 'monthly', false, 40, null),
  ('soc_gbp',         'social', 'Google Business posts',        'posting updates to Client''s Google Business Profile',                                         false, 10000, 'monthly', false, 50, null),
  ('soc_pinterest',   'social', 'Pinterest',                    'posting to Pinterest',                                                                         false, 10000, 'monthly', false, 60, null),
  ('soc_x',           'social', 'X (Twitter)',                  'posting to X',                                                                                 false, 10000, 'monthly', false, 70, null),
  ('soc_setup',       'social', 'Profile setup + new accounts', 'one-time profile optimization (bio, links, highlights, branding) on each included platform, and creation of any accounts Client does not yet have', true, null, 'one_time', true, 80, null),
  ('soc_more_posts',  'social', '5 posts a week instead of 3',  'up to 5 posts per week (about 21 a month) instead of 3',                                       false, 20000, 'monthly', false, 90, null),
  ('soc_replies',     'social', 'Reply to comments + DMs',      'replying to comments and direct messages on business days (Monday to Friday), escalating anything that needs Client''s answer', false, 20000, 'monthly', false, 95, null),
  ('soc_src_film',    'social', 'Hired crew films the content', 'on-site filming by a third-party photographer or videographer arranged by Designer, on the terms in Photo & Video Production', false, null, 'monthly', false, 120, null),
  -- Hired-crew shoot cadence (only when soc_src_film is ticked). Each shoot quoted later.
  ('soc_shoot_q3',    'social', 'Shoot every 3 months',         'one third-party content shoot every 3 months (about 2 hours, aiming for 10 to 15 short video clips and 25 to 40 photos), each quoted separately', true, null, 'monthly', true, 130, 'social_shoot_cadence'),
  ('soc_shoot_q2',    'social', 'Shoot every 2 months',         'one third-party content shoot every 2 months (about 2 hours, aiming for 10 to 15 short video clips and 25 to 40 photos), each quoted separately', true, null, 'monthly', false, 131, 'social_shoot_cadence'),
  ('soc_shoot_q1',    'social', 'Shoot every month',            'one third-party content shoot every month (about 2 hours, aiming for 10 to 15 short video clips and 25 to 40 photos), each quoted separately', true, null, 'monthly', false, 132, 'social_shoot_cadence'),
  -- Care Plan — handoff when hosting ends
  ('care_handoff',    'extras', 'Site handoff (leaving Care Plan)', 'delivery of the website files and handoff instructions when Client leaves the Care Plan', false, 10000, 'one_time', false, 70, null);

update public.catalog_items set quote_later = true where key in ('web_photos_shoot', 'soc_src_film', 'soc_shoot_q3', 'soc_shoot_q2', 'soc_shoot_q1');
update public.catalog_items set default_on = true where key = 'soc_setup';
update public.catalog_items set requires_item = 'soc_src_film' where choice_group = 'social_shoot_cadence';
