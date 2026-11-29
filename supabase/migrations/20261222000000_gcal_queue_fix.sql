-- Fix: a sync request that was never picked up (e.g. queued before the gcal_outbox_send trigger existed, or
-- while the function was unreachable) blocked every later request for that person, because a new one was
-- skipped while an older one waited. Now only a request from the last 2 minutes counts as "already waiting";
-- older unstarted ones are closed as stale (here once, and daily by queue_gcal_all).

create or replace function public._gcal_queue_name(p_name text) returns void
language sql security definer set search_path = public as $$
  insert into public.gcal_outbox (user_id)
  select l.user_id
  from public.gcal_links l join public.profiles p on p.id = l.user_id
  where p_name is not null and public._same_name(p.display_name, p_name)
    and not exists (select 1 from public.gcal_outbox o
                    where o.user_id = l.user_id and o.started_at is null
                      and o.created_at > now() - interval '2 minutes');
$$;

create or replace function public._gcal_queue_user(p_user uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.gcal_outbox (user_id)
  select l.user_id from public.gcal_links l
  where l.user_id = p_user
    and not exists (select 1 from public.gcal_outbox o
                    where o.user_id = p_user and o.started_at is null
                      and o.created_at > now() - interval '2 minutes');
$$;

create or replace function public.queue_gcal_all() returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  -- Requests nobody picked up within 10 minutes will not be: close them.
  update public.gcal_outbox set started_at = now(), done_at = now(), error = 'stale: never picked up'
  where started_at is null and created_at < now() - interval '10 minutes';
  insert into public.gcal_outbox (user_id)
  select l.user_id from public.gcal_links l
  where not exists (select 1 from public.gcal_outbox o
                    where o.user_id = l.user_id and o.started_at is null
                      and o.created_at > now() - interval '2 minutes');
  get diagnostics v_count = row_count;
  delete from public.gcal_outbox where done_at < now() - interval '7 days';
  return v_count;
end;
$$;

-- Close the ones stuck now.
update public.gcal_outbox set started_at = now(), done_at = now(), error = 'stale: never picked up'
where started_at is null and created_at < now() - interval '10 minutes';
