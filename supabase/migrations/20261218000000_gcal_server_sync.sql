-- Google Calendar sync from the server, so a user's calendar follows their shifts even while the app is closed
-- (e.g. an admin assigns them, or someone accepts their swap). The user connects once; the gcal edge function
-- keeps a Google refresh token for them here (service role only, never readable by anyone through the API),
-- and every change to a shift queues a sync for the people it concerns.

create table public.gcal_links (
  user_id       uuid primary key references public.profiles (id) on delete cascade,
  refresh_token text not null,
  google_email  text,
  created_at    timestamptz not null default now(),
  last_sync_at  timestamptz,
  last_error    text
);

-- Who needs a sync. A row is claimed (started_at) when the edge function starts on it; a change while no
-- unclaimed row is waiting adds one, so a big import queues one sync per person, not one per shift.
create table public.gcal_outbox (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  done_at    timestamptz,
  error      text
);

create index gcal_outbox_waiting on public.gcal_outbox (user_id) where started_at is null;

alter table public.gcal_links enable row level security;
alter table public.gcal_outbox enable row level security;
revoke all on public.gcal_links, public.gcal_outbox from public, anon, authenticated;

-- Queues a sync for whoever holds this roster name and has connected Google Calendar.
create function public._gcal_queue_name(p_name text) returns void
language sql security definer set search_path = public as $$
  insert into public.gcal_outbox (user_id)
  select l.user_id
  from public.gcal_links l join public.profiles p on p.id = l.user_id
  where p_name is not null and public._same_name(p.display_name, p_name)
    and not exists (select 1 from public.gcal_outbox o where o.user_id = l.user_id and o.started_at is null);
$$;

-- Queues a sync for one user (on connecting, or "sync now").
create function public._gcal_queue_user(p_user uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.gcal_outbox (user_id)
  select l.user_id from public.gcal_links l
  where l.user_id = p_user
    and not exists (select 1 from public.gcal_outbox o where o.user_id = p_user and o.started_at is null);
$$;

create function public._gcal_shift_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE'
     and old.assignee is not distinct from new.assignee
     and old.swap_requested is not distinct from new.swap_requested
     and old.night = new.night and old.slot = new.slot then
    return new;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    perform public._gcal_queue_name(old.assignee);
  end if;
  if tg_op in ('UPDATE', 'INSERT') and (tg_op = 'INSERT' or not public._same_name(old.assignee, new.assignee)) then
    perform public._gcal_queue_name(new.assignee);
  end if;
  return coalesce(new, old);
end;
$$;

create trigger gcal_shift_changed after insert or update or delete on public.shifts
  for each row execute function public._gcal_shift_changed();

-- The caller's connection, for the profile.
create function public.my_gcal_status()
returns table (connected boolean, google_email text, last_sync_at timestamptz, last_error text)
language sql stable security definer set search_path = public as $$
  select l.user_id is not null, l.google_email, l.last_sync_at, l.last_error
  from public._caller() c left join public.gcal_links l on l.user_id = c.id;
$$;

-- For the edge function (service role): a user's roster name and their shifts from yesterday on.
create function public.gcal_user_shifts(p_user uuid)
returns table (night date, slot smallint, swap_requested boolean)
language sql stable security definer set search_path = public as $$
  select s.night, s.slot, s.swap_requested
  from public.shifts s join public.profiles p on p.id = p_user
  where p.status = 'approved' and p.display_name is not null
    and public._same_name(s.assignee, p.display_name)
    and s.night >= (now() at time zone 'Asia/Jerusalem')::date - 1
  order by s.night, s.slot;
$$;

revoke execute on function public._gcal_queue_name(text), public._gcal_queue_user(uuid), public._gcal_shift_changed(),
  public.my_gcal_status(), public.gcal_user_shifts(uuid) from public, anon, authenticated;
grant execute on function public.my_gcal_status() to authenticated;
grant execute on function public._gcal_queue_user(uuid), public.gcal_user_shifts(uuid) to service_role;
