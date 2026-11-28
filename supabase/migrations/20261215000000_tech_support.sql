-- Technical support: one admin can be marked as the app's technical contact. "Report a bug" / "request a
-- feature" in the profile open a WhatsApp chat with that admin, using the phone from their profile, so the
-- number is shown only to approved members (like every member's phone) and never built into the app.

alter table public.profiles add column is_support boolean not null default false;

-- At most one technical contact.
create unique index profiles_one_support on public.profiles (is_support) where is_support;

-- Marks an approved admin as the technical contact (replacing the previous one); null clears it.
create function public.admin_set_support(p_user_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles := public._caller();
begin
  if not me.is_admin then
    raise exception 'admin_only';
  end if;
  if p_user_id is not null and not exists (
    select 1 from public.profiles where id = p_user_id and is_admin and status = 'approved'
  ) then
    raise exception 'support_must_be_admin';
  end if;
  update public.profiles set is_support = false where is_support and id is distinct from p_user_id;
  if p_user_id is not null then
    update public.profiles set is_support = true where id = p_user_id;
  end if;
end;
$$;

-- The technical contact, for approved members: who, and their phone (null when they have not added one).
-- Nothing while the contact is no longer an approved admin.
create function public.support_contact() returns table (user_id uuid, name text, phone text)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, p.phone
  from public.profiles p, public._caller() c
  where p.is_support and p.is_admin and p.status = 'approved';
$$;

revoke execute on function public.admin_set_support(uuid), public.support_contact() from public, anon;
grant execute on function public.admin_set_support(uuid), public.support_contact() to authenticated;
