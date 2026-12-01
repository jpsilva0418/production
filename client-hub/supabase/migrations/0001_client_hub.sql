-- JP Silva Digital · Client Hub — initial schema.
--
-- Model: one admin (JP) and invited client users. A client is a BUSINESS; people join it
-- through client_members. Every client-visible row carries client_id, and RLS decides
-- access: the admin sees everything, a member sees only rows of businesses they belong to.
-- JP-only data (private notes, internal pricing notes) lives in admin-only tables rather
-- than columns, so a client SELECT can never reach it.

create extension if not exists pgcrypto;
create schema if not exists app;

-- ── People ──────────────────────────────────────────────────────────────────
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  full_name  text not null default '',
  role       text not null default 'client' check (role in ('admin', 'client')),
  created_at timestamptz not null default now()
);

-- New auth users always start as clients. The admin role is granted only by SQL run by
-- the owner (see README) — nothing in the app can create an admin.
create function app.on_auth_user_created() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, lower(new.email), coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.on_auth_user_created();

create function app.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- ── Businesses ──────────────────────────────────────────────────────────────
create table public.clients (
  id            uuid primary key default gen_random_uuid(),
  business_name text not null check (length(business_name) between 1 and 200),
  contact_name  text not null default '',
  contact_email text not null default '',
  phone         text not null default '',
  website_url   text not null default '',
  industry      text not null default '',
  status        text not null default 'active' check (status in ('active', 'paused', 'past')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.client_members (
  client_id  uuid not null references public.clients (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (client_id, user_id)
);
create index client_members_user on public.client_members (user_id);

create function app.is_member(cid uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.client_members where client_id = cid and user_id = auth.uid());
$$;

-- ── Leads (inquiries from jpsilvadigital.com or entered by hand) ─────────────
create table public.inquiries (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default '',
  email       text not null default '',
  phone       text not null default '',
  business    text not null default '',
  website_url text not null default '',
  services    text not null default '',
  budget      text not null default '',
  message     text not null default '',
  source      text not null default 'manual',
  status      text not null default 'new' check (status in ('new', 'contacted', 'converted', 'closed')),
  client_id   uuid references public.clients (id) on delete set null,
  created_at  timestamptz not null default now()
);

-- ── Projects ────────────────────────────────────────────────────────────────
create table public.projects (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references public.clients (id) on delete cascade,
  name          text not null check (length(name) between 1 and 200),
  kind          text not null default 'website'
                  check (kind in ('website', 'seo', 'ads', 'branding', 'social', 'care', 'other')),
  stage         text not null default 'proposal'
                  check (stage in ('proposal', 'contract', 'build', 'review', 'live', 'care', 'closed')),
  summary       text not null default '',
  live_url      text not null default '',
  preview_url   text not null default '',
  launch_date   date,
  in_portfolio  boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, client_id)
);
create index projects_client on public.projects (client_id);

-- ── JP-only notes (never readable by a client) ──────────────────────────────
create table public.private_notes (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients (id) on delete cascade,
  body       text not null check (length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);

-- ── Change requests ─────────────────────────────────────────────────────────
create table public.requests (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.clients (id) on delete cascade,
  project_id  uuid,
  title       text not null check (length(title) between 1 and 200),
  details     text not null default '' check (length(details) <= 5000),
  kind        text not null default 'change' check (kind in ('change', 'fix', 'content', 'new', 'question', 'production')),
  priority    text not null default 'normal' check (priority in ('normal', 'urgent')),
  status      text not null default 'new'
                check (status in ('new', 'in_progress', 'waiting', 'quoted', 'done', 'declined')),
  -- A change outside the agreed scope is quoted before work starts (agreement §03).
  quote_cents bigint check (quote_cents is null or quote_cents >= 0),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, client_id),
  -- The project must belong to the same business: a client cannot attach a request to
  -- someone else's project even by guessing its id.
  foreign key (project_id, client_id) references public.projects (id, client_id) on delete cascade
);
create index requests_client on public.requests (client_id, status);

create table public.request_comments (
  id         uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  client_id  uuid not null,
  author_id  uuid references auth.users (id) on delete set null,
  body       text not null check (length(body) between 1 and 5000),
  created_at timestamptz not null default now(),
  foreign key (request_id, client_id) references public.requests (id, client_id) on delete cascade
);
create index request_comments_request on public.request_comments (request_id, created_at);

-- ── Files (bytes live in the private Storage bucket "client-files", path = client_id/…) ─
create table public.files (
  id           uuid primary key default gen_random_uuid(),
  client_id    uuid not null references public.clients (id) on delete cascade,
  project_id   uuid,
  storage_path text not null unique,
  name         text not null check (length(name) between 1 and 255),
  content_type text not null default 'application/octet-stream',
  size_bytes   bigint not null default 0 check (size_bytes >= 0),
  category     text not null default 'brand' check (category in ('brand', 'content', 'deliverable', 'other')),
  uploaded_by  uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  foreign key (project_id, client_id) references public.projects (id, client_id) on delete cascade,
  check (storage_path like client_id::text || '/%')
);

-- ── Agreements ──────────────────────────────────────────────────────────────
-- Built in the CRM from the master Website Design Agreement: ticked scope items + custom
-- lines + per-client pricing. The rendered text is frozen when it is SENT; from then on
-- nothing about it can change. Signing happens only through app.sign_agreement().
create table public.agreements (
  id               uuid primary key default gen_random_uuid(),
  client_id        uuid not null references public.clients (id) on delete cascade,
  project_id       uuid not null,
  title            text not null default 'Website Design Agreement',
  status           text not null default 'draft' check (status in ('draft', 'sent', 'signed', 'void')),
  config           jsonb not null default '{}'::jsonb,   -- scope keys, custom lines, pricing inputs
  total_cents      bigint not null default 0 check (total_cents >= 0),
  deposit_cents    bigint not null default 0 check (deposit_cents >= 0),
  monthly_cents    bigint not null default 0 check (monthly_cents >= 0),
  body             text not null default '',              -- frozen rendered text once sent
  body_sha256      text,
  issued_on        date,
  sent_at          timestamptz,
  signed_at        timestamptz,
  signer_user_id   uuid references auth.users (id) on delete set null,
  signer_name      text,
  signer_email     text,
  signer_ip        text,
  signer_agent     text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (project_id, client_id) references public.projects (id, client_id) on delete cascade,
  check (deposit_cents <= total_cents),
  check (status = 'draft' or (body <> '' and body_sha256 is not null and sent_at is not null)),
  check (status <> 'signed' or (signed_at is not null and signer_name is not null))
);
create index agreements_client on public.agreements (client_id);

create function app.guard_agreement() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'a sent agreement cannot be deleted'; end if;
    return old;
  end if;
  if old.status = 'signed' and new.status <> 'void' then
    raise exception 'a signed agreement cannot be changed';
  end if;
  if old.status in ('sent', 'signed', 'void') then
    if new.body is distinct from old.body or new.body_sha256 is distinct from old.body_sha256
       or new.config is distinct from old.config or new.total_cents is distinct from old.total_cents
       or new.deposit_cents is distinct from old.deposit_cents or new.monthly_cents is distinct from old.monthly_cents
       or new.client_id is distinct from old.client_id or new.project_id is distinct from old.project_id
       or new.issued_on is distinct from old.issued_on or new.sent_at is distinct from old.sent_at then
      raise exception 'a sent agreement is frozen; create a new version instead';
    end if;
  end if;
  if old.status = 'void' and new.status <> 'void' then raise exception 'a void agreement stays void'; end if;
  if old.status = 'signed' and (new.signed_at is distinct from old.signed_at
       or new.signer_name is distinct from old.signer_name or new.signer_email is distinct from old.signer_email
       or new.signer_ip is distinct from old.signer_ip or new.signer_agent is distinct from old.signer_agent
       or new.signer_user_id is distinct from old.signer_user_id) then
    raise exception 'signature evidence cannot be changed';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard_agreement before update or delete on public.agreements
  for each row execute function app.guard_agreement();

-- ── Billing items: deposits, final payments, change orders, monthly retainers ─
create table public.billing_items (
  id           uuid primary key default gen_random_uuid(),
  client_id    uuid not null references public.clients (id) on delete cascade,
  project_id   uuid,
  agreement_id uuid references public.agreements (id) on delete set null,
  label        text not null check (length(label) between 1 and 200),
  amount_cents bigint not null check (amount_cents > 0),
  kind         text not null default 'other'
                 check (kind in ('deposit', 'final', 'change_order', 'retainer', 'other')),
  due_on       date,
  status       text not null default 'due' check (status in ('scheduled', 'due', 'paid', 'void')),
  paid_at      timestamptz,
  paid_method  text not null default '',
  created_at   timestamptz not null default now(),
  foreign key (project_id, client_id) references public.projects (id, client_id) on delete cascade,
  check (status <> 'paid' or paid_at is not null)
);
create index billing_items_client on public.billing_items (client_id, status);

-- ── Activity log (append-only) ──────────────────────────────────────────────
create table public.activity (
  id         bigint generated always as identity primary key,
  client_id  uuid references public.clients (id) on delete cascade,
  actor_id   uuid,
  action     text not null,
  detail     jsonb not null default '{}'::jsonb,
  visible_to_client boolean not null default false,
  created_at timestamptz not null default now()
);
create function app.no_change() returns trigger language plpgsql as $$
begin raise exception 'the activity log is append-only'; end $$;
create trigger activity_append_only before update or delete on public.activity
  for each row execute function app.no_change();

create function app.log(cid uuid, act text, det jsonb default '{}', client_visible boolean default false)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.activity (client_id, actor_id, action, detail, visible_to_client)
  values (cid, auth.uid(), act, det, client_visible);
$$;

-- ── Client actions that need more than a plain insert ───────────────────────
-- Signing: only a member of the agreement's business, only while it is 'sent', and the
-- typed name must not be blank. Evidence is written here, never by the browser.
create function public.sign_agreement(p_agreement uuid, p_name text, p_ip text, p_agent text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.agreements; u_email text;
begin
  select * into a from public.agreements where id = p_agreement for update;
  if a.id is null or not app.is_member(a.client_id) then raise exception 'agreement not found'; end if;
  if a.status <> 'sent' then raise exception 'this agreement is not open for signing'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'type your full name to sign'; end if;
  select email into u_email from public.profiles where id = auth.uid();
  update public.agreements set status = 'signed', signed_at = now(), signer_user_id = auth.uid(),
    signer_name = trim(p_name), signer_email = u_email,
    signer_ip = left(coalesce(p_ip, ''), 100), signer_agent = left(coalesce(p_agent, ''), 300)
   where id = p_agreement;
  -- The deposit becomes due on signing (agreement §02).
  update public.billing_items set status = 'due'
   where agreement_id = p_agreement and status = 'scheduled' and kind = 'deposit';
  update public.projects set stage = 'build', updated_at = now()
   where id = a.project_id and stage in ('proposal', 'contract');
  perform app.log(a.client_id, 'agreement.signed', jsonb_build_object('agreement', a.id, 'name', trim(p_name)), true);
end $$;

-- ── Row Level Security ──────────────────────────────────────────────────────
alter table public.profiles         enable row level security;
alter table public.clients          enable row level security;
alter table public.client_members   enable row level security;
alter table public.inquiries        enable row level security;
alter table public.projects         enable row level security;
alter table public.private_notes    enable row level security;
alter table public.requests         enable row level security;
alter table public.request_comments enable row level security;
alter table public.files            enable row level security;
alter table public.agreements       enable row level security;
alter table public.billing_items    enable row level security;
alter table public.activity         enable row level security;

-- Admin: everything, on every table.
do $$ declare t text; begin
  foreach t in array array['profiles','clients','client_members','inquiries','projects','private_notes',
                           'requests','request_comments','files','agreements','billing_items'] loop
    execute format('create policy admin_all on public.%I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
  end loop;
end $$;
create policy admin_read on public.activity for select to authenticated using (app.is_admin());
create policy admin_insert on public.activity for insert to authenticated with check (app.is_admin() and actor_id = auth.uid());

-- Clients: read their own profile and their own businesses' rows. No access at all to
-- inquiries or private_notes.
create policy own_profile on public.profiles for select to authenticated using (id = auth.uid());
create policy member_read on public.clients for select to authenticated using (app.is_member(id));
create policy member_read on public.client_members for select to authenticated using (user_id = auth.uid());
create policy member_read on public.projects for select to authenticated using (app.is_member(client_id));
create policy member_read on public.requests for select to authenticated using (app.is_member(client_id));
create policy member_read on public.request_comments for select to authenticated using (app.is_member(client_id));
create policy member_read on public.files for select to authenticated using (app.is_member(client_id));
-- Drafts are JP's work in progress: a client sees an agreement only once it is sent.
create policy member_read on public.agreements for select to authenticated
  using (app.is_member(client_id) and status <> 'draft');
create policy member_read on public.billing_items for select to authenticated
  using (app.is_member(client_id) and status <> 'scheduled');
create policy member_read on public.activity for select to authenticated
  using (visible_to_client and app.is_member(client_id));

-- Clients may create: a new request, a comment, a file record — always as themselves,
-- only for their own business, and never with JP-controlled fields set.
create policy member_insert on public.requests for insert to authenticated
  with check (app.is_member(client_id) and created_by = auth.uid()
              and status = 'new' and quote_cents is null);
create policy member_insert on public.request_comments for insert to authenticated
  with check (app.is_member(client_id) and author_id = auth.uid());
create policy member_insert on public.files for insert to authenticated
  with check (app.is_member(client_id) and uploaded_by = auth.uid() and category <> 'deliverable');

-- Clients approve or decline a quoted change order — the only update they can make.
create function public.answer_quote(p_request uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.requests;
begin
  select * into r from public.requests where id = p_request for update;
  if r.id is null or not app.is_member(r.client_id) then raise exception 'request not found'; end if;
  if r.status <> 'quoted' then raise exception 'there is no open quote on this request'; end if;
  update public.requests set status = case when p_accept then 'in_progress' else 'declined' end,
    updated_at = now() where id = p_request;
  if p_accept then
    insert into public.billing_items (client_id, project_id, label, amount_cents, kind, status)
    values (r.client_id, r.project_id, 'Change order: ' || left(r.title, 180), r.quote_cents, 'change_order', 'due');
  end if;
  perform app.log(r.client_id, case when p_accept then 'quote.accepted' else 'quote.declined' end,
                  jsonb_build_object('request', r.id), true);
end $$;

revoke all on function public.sign_agreement(uuid, text, text, text) from public, anon;
revoke all on function public.answer_quote(uuid, boolean) from public, anon;
grant execute on function public.sign_agreement(uuid, text, text, text) to authenticated;
grant execute on function public.answer_quote(uuid, boolean) to authenticated;
revoke all on all tables in schema public from anon;
grant usage on schema app to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke update, delete on public.activity from authenticated;

-- ── Storage: one private bucket; objects live under <client_id>/… ───────────
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('client-files', 'client-files', false)
      on conflict (id) do nothing;
    execute $p$create policy client_files_admin on storage.objects for all to authenticated
      using (bucket_id = 'client-files' and app.is_admin())
      with check (bucket_id = 'client-files' and app.is_admin())$p$;
    execute $p$create policy client_files_member_read on storage.objects for select to authenticated
      using (bucket_id = 'client-files' and app.is_member(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy client_files_member_write on storage.objects for insert to authenticated
      with check (bucket_id = 'client-files' and app.is_member(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;
