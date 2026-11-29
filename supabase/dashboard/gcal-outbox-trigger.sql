-- Calls the gcal edge function for every new gcal_outbox row, so a user's Google Calendar follows a change to
-- their shifts within seconds. Run it in the SQL Editor after the gcal migrations and after the push-outbox
-- trigger (supabase/dashboard/push-outbox-trigger.sql): the project's address is taken from that trigger, so
-- there is nothing to type (a mistyped project id makes every call fail with "Could not resolve hostname").
-- No secret needed: gcal only claims the row by id and syncs its user if the row is still waiting.

create extension if not exists pg_net;

do $$
declare
  v_base text;
begin
  select substring(prosrc from '(https://[a-z0-9]+\.supabase\.co)') into v_base
  from pg_proc where proname = '_push_outbox_send';
  if v_base is null then
    raise exception 'Run supabase/dashboard/push-outbox-trigger.sql first (its URL is reused here).';
  end if;
  execute format($f$
    create or replace function public._gcal_outbox_send() returns trigger
    language plpgsql security definer set search_path = public as $b$
    begin
      perform net.http_post(
        url     := %L,
        body    := jsonb_build_object('type', 'INSERT', 'record', jsonb_build_object('id', new.id)),
        headers := '{"Content-Type": "application/json"}'::jsonb
      );
      return new;
    end;
    $b$;
  $f$, v_base || '/functions/v1/gcal');
end $$;

drop trigger if exists gcal_outbox_send on public.gcal_outbox;
create trigger gcal_outbox_send after insert on public.gcal_outbox
  for each row execute function public._gcal_outbox_send();
