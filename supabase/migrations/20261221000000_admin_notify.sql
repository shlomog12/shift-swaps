-- Admins choose which admin notices they get on their phone (and in the in-app inbox). First: a new user
-- waiting for approval, off until the admin turns it on. The notice opens the admin tab. The e-mail to
-- admins on sign-up stays as before.

alter table public.profiles add column notify_new_users boolean not null default false;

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

  insert into public.email_outbox (to_email, subject, body)
  select email,
         'משתמש חדש ממתין לאישור: ' || v_who,
         v_who || ' התחבר/ה לאפליקציית המשמרות ומחכה לאישור. אפשר לאשר או לדחות בלשונית ניהול.'
  from public.profiles
  where is_admin and email <> '';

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

-- The caller's admin notice choices.
create function public.my_admin_notify() returns table (new_users boolean)
language sql stable security definer set search_path = public as $$
  select c.notify_new_users from public._caller() c where c.is_admin;
$$;

create function public.set_admin_notify(p_new_users boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles := public._caller();
begin
  if not me.is_admin then
    raise exception 'admin_only';
  end if;
  update public.profiles set notify_new_users = coalesce(p_new_users, false) where id = me.id;
end;
$$;

revoke execute on function public.my_admin_notify(), public.set_admin_notify(boolean) from public, anon;
grant execute on function public.my_admin_notify(), public.set_admin_notify(boolean) to authenticated;
