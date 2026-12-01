-- Card payments through Stripe Checkout.
--
-- A bill becomes "paid by card" ONLY through record_stripe_payment(), which only the
-- service role can execute, and the service role is used only by the Stripe webhook route
-- after it has verified Stripe's signature. A page redirect after checkout never marks
-- anything paid. Each Stripe event is processed at most once (stripe_events).

alter table public.billing_items
  add column stripe_session_id text unique,
  add column paid_amount_cents bigint check (paid_amount_cents is null or paid_amount_cents >= 0);

create table public.stripe_events (
  id         text primary key,            -- Stripe event id (evt_…)
  type       text not null,
  created_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
create policy admin_read on public.stripe_events for select to authenticated using (app.is_admin());
revoke all on public.stripe_events from anon, authenticated;
grant select on public.stripe_events to authenticated;

-- Returns 'paid', 'duplicate' (event or bill already handled) or raises.
create function public.record_stripe_payment(p_event text, p_type text, p_bill uuid, p_session text, p_amount bigint)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.billing_items;
begin
  insert into public.stripe_events (id, type) values (p_event, p_type) on conflict (id) do nothing;
  if not found then return 'duplicate'; end if;
  select * into b from public.billing_items where id = p_bill for update;
  if b.id is null then raise exception 'bill not found'; end if;
  if b.status = 'paid' then return 'duplicate'; end if;
  if b.status <> 'due' then raise exception 'bill is not payable (status %)', b.status; end if;
  if p_amount <> b.amount_cents then raise exception 'amount mismatch: paid % for a % bill', p_amount, b.amount_cents; end if;
  update public.billing_items
     set status = 'paid', paid_at = now(), paid_method = 'card', paid_amount_cents = p_amount, stripe_session_id = p_session
   where id = p_bill;
  insert into public.activity (client_id, actor_id, action, detail, visible_to_client)
  values (b.client_id, null, 'bill.paid_by_card', jsonb_build_object('bill', b.id, 'amount', p_amount), true);
  return 'paid';
end $$;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
revoke all on function public.record_stripe_payment(text, text, uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.record_stripe_payment(text, text, uuid, text, bigint) to service_role;
