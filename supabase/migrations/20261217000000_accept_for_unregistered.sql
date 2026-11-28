-- Accepting an offer or a swap request made by an admin on behalf of a roster name without an account.
-- Such a record is kept under the admin's account with that name, but accepting it looked the name up from
-- the account, so the shift went to the admin (an offer), or the request was refused as changed. The name
-- now comes from the record itself (renames keep it current), as long as the account still holds that name
-- or is an admin who made it for someone.

create function public._record_name(p_account uuid, p_name text) returns text
language sql stable security definer set search_path = public as $$
  select p_name
  from public.profiles p
  where p.id = p_account and p.status = 'approved'
    and (public._same_name(p.display_name, p_name) or p.is_admin);
$$;

revoke execute on function public._record_name(uuid, text) from public, anon, authenticated;

create or replace function public.accept_offer(p_offer_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare
  me          public.profiles := public._me();
  o           public.swap_offers;
  s           public.shifts;
  v_volunteer text;
  other       public.swap_offers;
begin
  select * into o from public.swap_offers where id = p_offer_id for update;
  if o.id is null then
    raise exception 'offer_not_found';
  end if;
  if o.status <> 'pending' then
    raise exception 'offer_not_pending';
  end if;
  s := public._lock_shift(o.night, o.slot);
  perform public._require_owner_or_admin(me, s);
  perform public._require_future(o.night, o.slot);
  if not s.swap_requested or not public._same_name(s.assignee, o.requester) then
    raise exception 'stale_offer';
  end if;
  v_volunteer := public._record_name(o.volunteer_id, o.volunteer);
  if v_volunteer is null then
    raise exception 'stale_offer';
  end if;

  update public.shifts
     set assignee = v_volunteer, swap_requested = false, updated_at = now()
   where night = o.night and slot = o.slot;
  update public.swap_offers set status = 'accepted', decided_at = now() where id = o.id;

  for other in
    update public.swap_offers
       set status = 'declined', decided_at = now()
     where night = o.night and slot = o.slot and status = 'pending'
    returning *
  loop
    perform public._notify_id(
      other.volunteer_id,
      'המשמרת נמסרה למישהו אחר: ' || public._shift_label(o.night, o.slot),
      'תודה על ההתנדבות! המשמרת ב-' || public._shift_label(o.night, o.slot)
        || ' נמסרה ל-' || v_volunteer || '.');
  end loop;

  perform public._notify_id(
    o.volunteer_id,
    'החילוף אושר – המשמרת שלך: ' || public._shift_label(o.night, o.slot),
    s.assignee || ' אישר/ה את החילוף. המשמרת ב-' || public._shift_label(o.night, o.slot)
      || ' רשומה עכשיו עליך.');
  if o.price is not null then
    perform public._create_payment(o.night, o.slot, s.assignee, o.volunteer_id, v_volunteer, o.price, 'offer');
  end if;
  perform public._log(me, 'swap', o.night, o.slot,
                      jsonb_build_object('from', s.assignee, 'to', v_volunteer, 'price', o.price));
end;
$$;

create or replace function public.accept_swap_request(p_request_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare
  me          public.profiles := public._me();
  r           public.swap_requests;
  s           public.shifts;
  g           public.shifts;
  v_requester text;
begin
  select * into r from public.swap_requests where id = p_request_id for update;
  if r.id is null then
    raise exception 'request_not_found';
  end if;
  if r.status <> 'pending' then
    raise exception 'request_not_pending';
  end if;
  s := public._lock_shift(r.night, r.slot);
  perform public._require_owner_or_admin(me, s);
  perform public._require_future(r.night, r.slot);
  if not public._same_name(s.assignee, r.owner) then
    raise exception 'stale_request';
  end if;
  v_requester := public._record_name(r.requester_id, r.requester);
  if v_requester is null then
    raise exception 'stale_request';
  end if;
  if r.give_night is not null then
    g := public._lock_shift(r.give_night, r.give_slot);
    perform public._require_future(r.give_night, r.give_slot);
    if not public._same_name(g.assignee, v_requester) then
      raise exception 'stale_request';
    end if;
  end if;

  -- Mark it accepted first, so the clean-up in _assign does not cancel it.
  update public.swap_requests set status = 'accepted', decided_at = now() where id = r.id;
  perform public._assign(r.night, r.slot, v_requester);
  if r.give_night is not null then
    perform public._assign(r.give_night, r.give_slot, s.assignee);
  end if;

  perform public._notify_id(
    r.requester_id,
    'בקשת החילוף אושרה – המשמרת שלך: ' || public._shift_label(r.night, r.slot),
    s.assignee || ' אישר/ה את בקשת החילוף. המשמרת ב-' || public._shift_label(r.night, r.slot)
      || ' רשומה עכשיו עליך'
      || case when r.give_night is null then '.'
              else ', והמשמרת שלך ב-' || public._shift_label(r.give_night, r.give_slot)
                   || ' עברה ל-' || s.assignee || '.' end);
  if r.price is not null then
    perform public._create_payment(r.night, r.slot, s.assignee, r.requester_id, v_requester, r.price, 'request');
  end if;
  perform public._log(me, 'accept_swap_request', r.night, r.slot,
                      jsonb_build_object('from', s.assignee, 'to', v_requester,
                                         'give_night', r.give_night, 'give_slot', r.give_slot, 'price', r.price));
end;
$$;
