-- RSVPs from eastwood.html. Already applied in Booking App; kept here as the record.
create table public.meetup_rsvps (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  event text not null default 'eastwood-2027-01-09',
  ref text not null unique,
  full_name text not null,
  email text not null,
  mobile text not null,
  business text,
  owner_emailed boolean not null default false,
  guest_emailed boolean not null default false,
  status text not null default 'confirmed' check (status in ('confirmed','waitlist')),
  unique (event, email)
);
alter table public.meetup_rsvps enable row level security;
revoke all on public.meetup_rsvps from anon, authenticated;

-- Saves one RSVP. The lock makes two people who press the button together take turns, so the cap always holds.
-- Once anyone is waiting, newcomers wait behind them even if a slot frees up.
create function public.meetup_rsvp_join(p_event text, p_cap int, p_ref text, p_name text, p_email text, p_mobile text, p_business text, p_waitlist boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare v_status text; v_conf int; v_wait int;
begin
  perform pg_advisory_xact_lock(hashtext('meetup_rsvps:' || p_event));
  select status into v_status from public.meetup_rsvps where event = p_event and email = p_email;
  if found then return jsonb_build_object('result','already','status',v_status); end if;
  select count(*) filter (where status='confirmed'), count(*) filter (where status='waitlist') into v_conf, v_wait
    from public.meetup_rsvps where event = p_event;
  if v_conf + v_wait >= 500 then return jsonb_build_object('result','closed'); end if;
  if v_conf < p_cap and v_wait = 0 then v_status := 'confirmed'; v_conf := v_conf + 1;
  elsif p_waitlist then v_status := 'waitlist'; v_wait := v_wait + 1;
  else return jsonb_build_object('result','full'); end if;
  insert into public.meetup_rsvps(event, ref, full_name, email, mobile, business, status)
    values (p_event, p_ref, p_name, p_email, p_mobile, p_business, v_status);
  return jsonb_build_object('result','saved','status',v_status,'confirmed',v_conf,'waitlist',v_wait);
end $$;
revoke all on function public.meetup_rsvp_join(text,int,text,text,text,text,text,boolean) from public, anon, authenticated;
grant execute on function public.meetup_rsvp_join(text,int,text,text,text,text,text,boolean) to service_role;
