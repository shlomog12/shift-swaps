-- A daily reminder for admins to message the night's guards on WhatsApp. Each admin chooses whether to get it,
-- at what time (Israel time) and the message. At that time the admin gets a notice (on the phone if
-- notifications are on, and always in the in-app inbox); it opens a screen with both guards, the message
-- ready for each, and a button that opens a WhatsApp chat with that guard. Nothing is sent automatically.

create table public.guard_reminders (
  admin_id     uuid primary key references public.profiles (id) on delete cascade,
  enabled      boolean not null default false,
  send_time    time not null default '20:00',
  template     text not null default '' check (length(template) <= 1000),
  last_sent_on date
);

alter table public.guard_reminders enable row level security;
-- No policies: only the functions below read and write it.

-- The night a reminder at this Israel time is about: in the evening and during the day, the coming night (dated
-- the next day, as a shift is dated by the day its hours fall on); after midnight and until 06:00, the night
-- already under way.
create function public._reminder_night(p_local timestamp) returns date
language sql immutable as $$
  select case when p_local::time < '06:00' then p_local::date else p_local::date + 1 end;
$$;

-- The caller's own settings (also while acting for someone: they are the admin's, not that user's).
create function public.my_guard_reminder() returns table (enabled boolean, send_time text, template text)
language sql stable security definer set search_path = public as $$
  select coalesce(g.enabled, false), to_char(coalesce(g.send_time, '20:00'), 'HH24:MI'), coalesce(g.template, '')
  from public._caller() c
  left join public.guard_reminders g on g.admin_id = c.id
  where c.is_admin;
$$;

create function public.set_guard_reminder(p_enabled boolean, p_send_time text, p_template text) returns void
language plpgsql security definer set search_path = public as $$
declare
  me     public.profiles := public._caller();
  v_time time;
  v_now  timestamp := now() at time zone 'Asia/Jerusalem';
begin
  if not me.is_admin then
    raise exception 'admin_only';
  end if;
  begin
    v_time := p_send_time::time;
  exception when others then
    raise exception 'invalid_time';
  end;
  if length(coalesce(p_template, '')) > 1000 then
    raise exception 'template_too_long';
  end if;
  insert into public.guard_reminders as g (admin_id, enabled, send_time, template, last_sent_on)
  values (me.id, coalesce(p_enabled, false), v_time, coalesce(p_template, ''),
          -- A time already past today waits for tomorrow, rather than arriving right away.
          case when v_time <= v_now::time then v_now::date end)
  on conflict (admin_id) do update
    set enabled = excluded.enabled, template = excluded.template, send_time = excluded.send_time,
        last_sent_on = case when g.send_time = excluded.send_time then g.last_sent_on
                            else greatest(g.last_sent_on, excluded.last_sent_on) end;
end;
$$;

-- Run by pg_cron every few minutes: each admin whose time has come (within the last hour, once a day) gets the
-- notice. Returns how many were sent.
create function public.queue_guard_reminders(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := p_now at time zone 'Asia/Jerusalem';
  v_days  text[] := array['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  v_count integer := 0;
  r       record;
  v_due   timestamp;
  v_night date;
  v_who   text;
begin
  for r in
    select g.* from public.guard_reminders g
    join public.profiles p on p.id = g.admin_id
    where g.enabled and p.is_admin
  loop
    -- The latest moment this admin's time came: today's, or yesterday's if today's is still ahead.
    v_due := v_local::date + r.send_time;
    if v_due > v_local then
      v_due := v_due - interval '1 day';
    end if;
    continue when v_local - v_due >= interval '1 hour' or r.last_sent_on >= v_due::date;

    update public.guard_reminders set last_sent_on = v_due::date where admin_id = r.admin_id;
    v_night := public._reminder_night(v_due);
    select string_agg(s.assignee, ' ו־' order by s.slot) into v_who
    from public.shifts s where s.night = v_night and s.assignee is not null;
    continue when v_who is null; -- nobody to remind (no shifts that night)

    perform public._push(
      r.admin_id,
      'תזכורת לשומרי הלילה',
      'הלילה שבין ' || v_days[extract(dow from v_night - 1)::int + 1] || ' ל' || v_days[extract(dow from v_night)::int + 1]
        || ': ' || v_who || '. לחיצה פותחת את ההודעות לוואטסאפ.',
      './?remind=' || to_char(v_night, 'YYYY-MM-DD'));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public._reminder_night(timestamp), public.my_guard_reminder(),
  public.set_guard_reminder(boolean, text, text), public.queue_guard_reminders(timestamptz)
  from public, anon, authenticated;
grant execute on function public.my_guard_reminder(), public.set_guard_reminder(boolean, text, text) to authenticated;

-- Every 5 minutes, when pg_cron is available (as for the shift reminders).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.unschedule(jobid) from cron.job where jobname = 'guard-reminders';
      perform cron.schedule('guard-reminders', '*/5 * * * *', 'select public.queue_guard_reminders()');
    exception when others then
      raise notice 'guard reminders not scheduled: %', sqlerrm;
    end;
  end if;
end;
$$;
