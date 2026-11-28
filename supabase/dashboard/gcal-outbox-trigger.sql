-- Calls the gcal edge function for every new gcal_outbox row, so a user's Google Calendar follows a change to
-- their shifts within seconds. Replace PROJECT_REF with the project's id (from the dashboard URL) and run it in
-- the SQL Editor, after the 20261218000000_gcal_server_sync.sql migration.
-- No secret needed: gcal only claims the row by id and syncs its user if the row is still waiting.

create extension if not exists pg_net;

create or replace function public._gcal_outbox_send() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url     := 'https://PROJECT_REF.supabase.co/functions/v1/gcal',
    body    := jsonb_build_object('type', 'INSERT', 'record', jsonb_build_object('id', new.id)),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return new;
end;
$$;

drop trigger if exists gcal_outbox_send on public.gcal_outbox;
create trigger gcal_outbox_send after insert on public.gcal_outbox
  for each row execute function public._gcal_outbox_send();
