-- Whether the person with a roster name gets phone notifications from the app (an account with that name and a
-- device). Only yes or no. A volunteer sees it after volunteering: without notifications the owner will not know
-- until they open the app, so the app asks the volunteer to tell them on WhatsApp.
create function public.name_gets_push(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._me(); -- approved members only
  return exists (
    select 1 from public.profiles p
    join public.push_subscriptions s on s.user_id = p.id
    where public._same_name(p.display_name, p_name) and p.status = 'approved');
end;
$$;

revoke execute on function public.name_gets_push(text) from public, anon;
grant execute on function public.name_gets_push(text) to authenticated;
