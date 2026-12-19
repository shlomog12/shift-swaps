-- Assistants signed in through the OAuth server (the MCP server, supabase/functions/mcp) may only read.
--
-- An OAuth access token is a regular user token plus a `client_id` claim, so on its own it could do anything
-- the user can do in the app. This pre-request check runs before every Data API request and refuses any
-- request with such a token that is not GET or HEAD. GET and HEAD run in a read-only transaction, so even a
-- function called with GET cannot write. Tokens of the app itself carry no `client_id` and are not affected.
--
-- To let assistants make changes later, allow those requests here (by `request.path`), one by one.

create or replace function public.check_request()
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_claims text := nullif(current_setting('request.jwt.claims', true), '');
  v_method text := current_setting('request.method', true);
  v_client text;
begin
  if v_claims is null then
    return;
  end if;
  begin
    v_client := v_claims::jsonb ->> 'client_id';
  exception when others then
    return; -- Not JSON: not ours to judge; PostgREST rejects a bad token itself.
  end;
  if v_client is null or v_method in ('GET', 'HEAD', 'OPTIONS') then
    return;
  end if;
  raise sqlstate 'PGRST' using
    message = json_build_object(
      'code', 'oauth_read_only',
      'message', 'Assistants connected through OAuth can only read the roster.')::text,
    detail = json_build_object('status', 403)::text;
end;
$$;

grant execute on function public.check_request() to anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'alter role authenticator set pgrst.db_pre_request = ''public.check_request''';
  end if;
end;
$$;

notify pgrst, 'reload config';
