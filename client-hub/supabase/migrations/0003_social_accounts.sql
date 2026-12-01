-- Each client's social media accounts: which platforms, the handle/link, and whether the
-- account already exists or JP creates it. Access is granted through each platform's
-- partner/manager tools (Meta Business Suite etc.) — there is deliberately NO column for a
-- password, and the app never asks for one.
create table public.social_accounts (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients (id) on delete cascade,
  platform   text not null check (platform in
               ('instagram', 'facebook', 'tiktok', 'linkedin', 'youtube', 'google_business', 'pinterest', 'x', 'other')),
  handle     text not null default '' check (length(handle) <= 200),
  url        text not null default '' check (length(url) <= 500),
  ownership  text not null default 'client_has' check (ownership in ('client_has', 'jp_creates')),
  access     text not null default 'pending' check (access in ('pending', 'granted', 'not_needed')),
  managed    boolean not null default true,   -- part of the current social management plan
  created_at timestamptz not null default now(),
  unique (client_id, platform, handle)
);
alter table public.social_accounts enable row level security;
create policy admin_all on public.social_accounts for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy member_read on public.social_accounts for select to authenticated using (app.is_member(client_id));
grant select, insert, update, delete on public.social_accounts to authenticated;
