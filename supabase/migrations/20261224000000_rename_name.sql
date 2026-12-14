-- Renaming a roster name everywhere, also a name nobody has signed in with yet: a typo, or the same person
-- entered twice ("משה" and "משה כהן"). Renaming to a name that is already on the roster merges the two.
-- Every place a roster name is kept follows: the current and the original roster, swap offers and requests,
-- payments, an admin acting for the name, and the account that holds it (if any). The history keeps the
-- old name on past entries; the rename itself is recorded, so the original roster can be rebuilt from it.

create function public.admin_rename_name(p_from text, p_to text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  me        public.profiles := public._me();
  v_from    text := public._clean_name(p_from);
  v_to      text := public._clean_name(p_to);
  from_user public.profiles;
  to_user   public.profiles;
  v_merge   boolean;
  v_count   integer;
begin
  perform public._require_admin(me);
  if v_from is null or v_to is null or length(v_to) < 2 or length(v_to) > 60 then
    raise exception 'invalid_name';
  end if;
  if v_from = v_to then
    return 0;
  end if;

  select * into from_user from public.profiles where public._same_name(display_name, v_from) limit 1 for update;
  select * into to_user from public.profiles
   where public._same_name(display_name, v_to) and id is distinct from from_user.id limit 1;
  -- Two accounts cannot become one person: one of them first has to be unlinked from its name.
  if from_user.id is not null and to_user.id is not null then
    raise exception 'both_registered';
  end if;

  v_merge := not public._same_name(v_from, v_to)
    and (to_user.id is not null
         or exists (select 1 from public.shifts
                     where public._same_name(assignee, v_to) or public._same_name(planned_assignee, v_to)));
  select count(*) into v_count from public.shifts
   where public._same_name(assignee, v_from) or public._same_name(planned_assignee, v_from);

  -- The account first, so the calendar sync queued by the shift updates below reaches it under the new name.
  if from_user.id is not null then
    update public.profiles set display_name = v_to where id = from_user.id;
  end if;

  update public.shifts set assignee = v_to, updated_at = now() where public._same_name(assignee, v_from);
  update public.shifts set planned_assignee = v_to where public._same_name(planned_assignee, v_from);
  update public.swap_offers set requester = v_to where public._same_name(requester, v_from);
  update public.swap_offers set volunteer = v_to where public._same_name(volunteer, v_from);
  update public.swap_requests set owner = v_to where public._same_name(owner, v_from);
  update public.swap_requests set requester = v_to where public._same_name(requester, v_from);
  update public.swap_payments set payer = v_to, payer_id = coalesce(payer_id, to_user.id)
   where public._same_name(payer, v_from);
  update public.swap_payments set payee = v_to, payee_id = coalesce(payee_id, to_user.id)
   where public._same_name(payee, v_from);
  update public.acting_as set target_name = v_to where public._same_name(target_name, v_from);

  perform public._log(me, 'admin_rename_name', null, null,
                      jsonb_build_object('from', v_from, 'to', v_to, 'merged', v_merge, 'shifts', v_count,
                                         'shifts_renamed', true));
  return v_count;
end;
$$;

revoke execute on function public.admin_rename_name(text, text) from public, anon;
grant execute on function public.admin_rename_name(text, text) to authenticated;
