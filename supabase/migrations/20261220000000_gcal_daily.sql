-- A daily Google Calendar sync for everyone who connected it, as a safety net: an event deleted or edited in
-- the calendar comes back even if nothing about that person's shifts changes. Each queued row is picked up by
-- the gcal_outbox_send trigger (supabase/dashboard/gcal-outbox-trigger.sql), like any other sync.

create function public.queue_gcal_all() returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  insert into public.gcal_outbox (user_id)
  select l.user_id from public.gcal_links l
  where not exists (select 1 from public.gcal_outbox o where o.user_id = l.user_id and o.started_at is null);
  get diagnostics v_count = row_count;
  -- Keep the queue small: finished rows older than a week are no longer useful.
  delete from public.gcal_outbox where done_at < now() - interval '7 days';
  return v_count;
end;
$$;

revoke execute on function public.queue_gcal_all() from public, anon, authenticated;

-- Every day at 03:00 UTC (05:00 in winter, 06:00 in summer in Israel), when pg_cron can be enabled.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.unschedule(jobid) from cron.job where jobname = 'gcal-daily-sync';
      perform cron.schedule('gcal-daily-sync', '0 3 * * *', 'select public.queue_gcal_all()');
    exception when others then
      raise notice 'daily calendar sync not scheduled: %', sqlerrm;
    end;
  end if;
end;
$$;
