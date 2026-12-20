-- For admins: which roster names have an account with a phone and with phone notifications, so the names
-- panel can show (and filter) who still has something to set up. Only yes or no: no numbers, no devices.
create function public.admin_name_details() returns table (name text, has_phone boolean, has_push boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public._caller()).is_admin then
    raise exception 'admin_only';
  end if;
  return query
  select p.display_name, coalesce(p.phone, '') <> '',
         exists (select 1 from public.push_subscriptions s where s.user_id = p.id)
  from public.profiles p
  where p.display_name is not null and p.status = 'approved';
end;
$$;

revoke execute on function public.admin_name_details() from public, anon;
grant execute on function public.admin_name_details() to authenticated;
