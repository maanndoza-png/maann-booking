-- Sends host sign-ups and confirmed app payments to Webapp Lighthouse.
-- Run once in the Booking App project's SQL editor. Safe to run again.
--
-- Triggers write events to a queue; a job sends them every 5 minutes, signed with the key saved in Vault as
-- 'lighthouse_signing_key'. Without that key nothing is sent and the queue waits. Never write the key in this file.
-- Guests, staff and guests' bookings are left out.

create extension if not exists pg_net;
create extension if not exists pg_cron;

begin;

create table if not exists app_private.lighthouse_outbox (
  id text primary key,                          -- also the event id, so Lighthouse ignores repeats
  payload jsonb not null,
  created_at timestamptz not null default now(),
  next_try_at timestamptz not null default now(),
  attempts integer not null default 0,
  request_id bigint,                            -- pg_net request waiting for its answer
  sent_at timestamptz,
  last_error text
);
alter table app_private.lighthouse_outbox enable row level security;
revoke all on app_private.lighthouse_outbox from public, anon, authenticated;

alter table public.slambook_orders add column if not exists affiliate text;
alter table public.unlock_requests add column if not exists amount numeric check (amount >= 0);

create or replace function app_private.lighthouse_affiliate(p text) returns text
language sql immutable set search_path to '' as $$
  select case when upper(btrim(p)) ~ '^[A-Z0-9_-]{2,30}$' then upper(btrim(p)) end
$$;

create or replace function app_private.lighthouse_queue(p_type text, p_ref text, p_at timestamptz, p_data jsonb) returns void
language sql security definer set search_path to '' as $$
  insert into app_private.lighthouse_outbox (id, payload)
  values (p_type || ':' || p_ref, jsonb_build_object('id', p_type || ':' || p_ref, 'type', p_type,
    'at', to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'data', jsonb_strip_nulls(p_data)))
  on conflict (id) do nothing
$$;

-- A problem here must never stop a sign-up or an approval, so each trigger only warns.
create or replace function app_private.lighthouse_on_host() returns trigger
language plpgsql security definer set search_path to '' as $$
declare aff text;
begin
  select app_private.lighthouse_affiliate(u.raw_user_meta_data->>'affiliate') into aff from auth.users u where u.id = new.id;
  -- Paid first and opened the account on another device: take the code from the order.
  if aff is null then
    select o.affiliate into aff from public.slambook_orders o
    where lower(o.email) = lower(new.email) and o.affiliate is not null order by o.created_at limit 1;
  end if;
  perform app_private.lighthouse_queue('user.signed_up', new.id::text, new.created_at, jsonb_build_object(
    'user_id', new.id, 'name', coalesce(nullif(new.business_name, ''), new.name), 'email', new.email, 'affiliate', aff));
  return new;
exception when others then
  raise warning 'lighthouse sign-up event: %', sqlerrm;
  return new;
end $$;

create or replace function app_private.lighthouse_on_unlock() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  perform app_private.lighthouse_queue('payment.received', 'unlock-' || new.id, coalesce(new.resolved_at, now()),
    jsonb_build_object('user_id', p.id, 'name', coalesce(nullif(p.business_name, ''), p.name), 'email', p.email, 'amount', new.amount))
  from public.profiles p where p.id = new.owner_id;
  return new;
exception when others then
  raise warning 'lighthouse unlock event: %', sqlerrm;
  return new;
end $$;

create or replace function app_private.lighthouse_on_order() returns trigger
language plpgsql security definer set search_path to '' as $$
declare host uuid;
begin
  -- Buyers may not have an account yet; then the payment is sent without a user_id.
  select p.id into host from public.profiles p where lower(p.email) = lower(new.email) and p.role = 'host' limit 1;
  perform app_private.lighthouse_queue('payment.received', 'order-' || new.ref, now(), jsonb_build_object(
    'user_id', host, 'name', new.full_name, 'email', new.email, 'affiliate', app_private.lighthouse_affiliate(new.affiliate), 'amount', new.amount));
  return new;
exception when others then
  raise warning 'lighthouse order event: %', sqlerrm;
  return new;
end $$;

drop trigger if exists lighthouse_host on public.profiles;
create trigger lighthouse_host after insert on public.profiles
  for each row when (new.role = 'host') execute function app_private.lighthouse_on_host();

drop trigger if exists lighthouse_unlock on public.unlock_requests;
create trigger lighthouse_unlock after update of status on public.unlock_requests
  for each row when (old.status is distinct from new.status and new.status = 'approved' and new.amount > 0)
  execute function app_private.lighthouse_on_unlock();

-- An order is a payment only once the proof was checked and its status set to 'paid'.
drop trigger if exists lighthouse_order on public.slambook_orders;
create trigger lighthouse_order after update of status on public.slambook_orders
  for each row when (old.status is distinct from new.status and new.status = 'paid' and new.amount > 0)
  execute function app_private.lighthouse_on_order();

-- Approving an unlock now also records the amount received.
drop function if exists public.admin_resolve_unlock(uuid, boolean, integer);
create or replace function public.admin_resolve_unlock(p_request uuid, p_approve boolean, p_months integer default 1, p_amount numeric default null)
returns void language plpgsql security definer set search_path to '' as $$
declare r public.unlock_requests;
begin
  if not app_private.is_admin() then raise exception 'Not allowed.'; end if;
  select * into r from public.unlock_requests where id = p_request and status = 'pending' for update;
  if not found then raise exception 'Request not found or already handled.'; end if;
  if p_approve then
    insert into public.industry_access (owner_id, industry, paid_until, source)
      values (r.owner_id, r.industry, now() + make_interval(months => greatest(coalesce(p_months, 1), 1)), 'paid')
      on conflict (owner_id, industry) do update set paid_until = greatest(coalesce(public.industry_access.paid_until, now()), now()) + make_interval(months => greatest(coalesce(p_months, 1), 1)), source = 'paid';
  end if;
  update public.unlock_requests set status = case when p_approve then 'approved' else 'declined' end, resolved_at = now(),
    amount = case when p_approve then p_amount end where id = r.id;
end $$;
revoke all on function public.admin_resolve_unlock(uuid, boolean, integer, numeric) from public, anon;
grant execute on function public.admin_resolve_unlock(uuid, boolean, integer, numeric) to authenticated, service_role;

create or replace function app_private.lighthouse_flush() returns void
language plpgsql security definer set search_path to '' as $$
declare
  secret text;
  e app_private.lighthouse_outbox;
begin
  if not pg_try_advisory_xact_lock(hashtext('lighthouse_flush')) then return; end if;

  -- 1. Read the answers to earlier sends. No answer within 15 minutes counts as failed; a repeat is harmless.
  update app_private.lighthouse_outbox o set
    request_id = null,
    sent_at = case when a.ok then now() end,
    last_error = case when not a.ok then a.why end,
    next_try_at = now() + least(interval '5 minutes' * power(2, least(o.attempts, 10)), interval '6 hours')
  from (
    select w.id, coalesce(r.status_code = 200, false) as ok,
      left(coalesce(r.error_msg, r.status_code || ' ' || r.content, 'no answer'), 300) as why
    from app_private.lighthouse_outbox w left join net._http_response r on r.id = w.request_id
    where w.request_id is not null and (r.id is not null or w.next_try_at < now() - interval '15 minutes')
  ) a where a.id = o.id;

  -- 2. Send what is due.
  select btrim(decrypted_secret, E' \t\r\n') into secret from vault.decrypted_secrets where name = 'lighthouse_signing_key';
  if coalesce(secret, '') = '' then return; end if;
  for e in
    select * from app_private.lighthouse_outbox o
    where o.sent_at is null and o.request_id is null and o.next_try_at <= now()
      -- a payment waits for its host's sign-up, which carries the affiliate
      and not exists (select 1 from app_private.lighthouse_outbox s where s.sent_at is null and s.id <> o.id
                      and s.id = 'user.signed_up:' || (o.payload->'data'->>'user_id'))
    order by o.created_at limit 50
  loop
    -- pg_net sends body::text as UTF-8, so that exact text is what gets signed.
    update app_private.lighthouse_outbox set attempts = attempts + 1, next_try_at = now(), request_id = net.http_post(
      url := 'https://ruzjwnacqewwupohlhmq.supabase.co/functions/v1/lh-ingest?app=booking',
      body := e.payload,
      headers := jsonb_build_object('Content-Type', 'application/json', 'X-Signature',
        'sha256=' || encode(extensions.hmac(convert_to(e.payload::text, 'UTF8'), convert_to(secret, 'UTF8'), 'sha256'), 'hex')),
      timeout_milliseconds := 10000)
    where id = e.id;
  end loop;
end $$;

revoke all on function app_private.lighthouse_affiliate(text), app_private.lighthouse_queue(text, text, timestamptz, jsonb),
  app_private.lighthouse_on_host(), app_private.lighthouse_on_unlock(), app_private.lighthouse_on_order(),
  app_private.lighthouse_flush() from public, anon, authenticated;

select cron.schedule('lighthouse-flush', '*/5 * * * *', 'select app_private.lighthouse_flush()');

commit;
