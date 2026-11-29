-- The app sends no e-mails: every notice goes to the in-app inbox and, when turned on, to the phone. The e-mail
-- queue was never delivered (no sender is set up), so it only collected names and addresses. Notices no longer
-- go into it, and what it held is deleted. The table stays, empty, for an optional sender later.

create or replace function public._notify_id(p_id uuid, p_subject text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_id is not null then
    perform public._push(p_id, p_subject, p_body);
  end if;
end;
$$;

create or replace function public._notify_name(p_name text, p_subject text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  for v_id in select id from public.profiles where public._same_name(display_name, p_name) loop
    perform public._push(v_id, p_subject, p_body);
  end loop;
end;
$$;

-- Sign-up: keep the Google name, and tell the admins who asked for it (no e-mail).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_google_name text := coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name');
  v_who         text := coalesce(v_google_name, new.email, '') || ' (' || coalesce(new.email, '') || ')';
  v_admin       uuid;
begin
  insert into public.profiles (id, email, google_name)
  values (new.id, coalesce(new.email, ''), v_google_name)
  on conflict (id) do nothing;

  for v_admin in
    select id from public.profiles where is_admin and status = 'approved' and notify_new_users
  loop
    perform public._push(
      v_admin,
      'משתמש חדש ממתין לאישור',
      v_who || ' נכנסו לאפליקציה ומחכים לאישור. אפשר לאשר או לדחות בלשונית ניהול.',
      './?tab=admin');
  end loop;
  return new;
end;
$$;

delete from public.email_outbox;
