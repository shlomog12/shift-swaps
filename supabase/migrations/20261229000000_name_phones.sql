-- A phone for a roster name nobody has signed in with yet, added by an admin, so WhatsApp messages about swaps
-- and the guard reminders open that person's chat too. It waits in name_phones only until the name has an
-- account: when an approved account takes the name, the number moves into the account (unless it already has
-- one) and leaves name_phones. So every person's number lives in one place.

create table public.name_phones (
  name       text not null,
  phone      text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
create unique index name_phones_name_key on public.name_phones (lower(name));
alter table public.name_phones enable row level security;
revoke all on public.name_phones from public, anon, authenticated;

-- 050-1234567 / +972 50... / 00972... -> 972501234567; empty -> null; anything else raises invalid_phone.
create function public._norm_phone(p_phone text) returns text
language plpgsql immutable as $$
declare
  v text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if v = '' then
    return null;
  elsif v like '00%' then
    v := substr(v, 3);
  elsif v ~ '^0\d{8,9}$' then
    v := '972' || substr(v, 2);
  end if;
  if v !~ '^[1-9]\d{8,14}$' then
    raise exception 'invalid_phone';
  end if;
  return v;
end;
$$;

-- For admins: sets (or with an empty phone, removes) the phone of a roster name. A name with an account gets
-- it in the account, which its owner can change in the profile; a name without one, in name_phones.
create function public.admin_set_name_phone(p_name text, p_phone text) returns text
language plpgsql security definer set search_path = public as $$
declare
  me      public.profiles := public._caller();
  v_name  text := public._clean_name(p_name);
  v_phone text := public._norm_phone(p_phone);
  v_user  uuid;
begin
  perform public._require_admin(me);
  if v_name is null then
    raise exception 'invalid_name';
  end if;
  select id into v_user from public.profiles
   where status = 'approved' and public._same_name(display_name, v_name) limit 1;
  if v_user is not null then
    update public.profiles set phone = v_phone where id = v_user;
  elsif v_phone is null then
    delete from public.name_phones where public._same_name(name, v_name);
  else
    insert into public.name_phones (name, phone, updated_by) values (v_name, v_phone, me.id)
    on conflict ((lower(name))) do update set phone = excluded.phone, updated_at = now(), updated_by = me.id;
  end if;
  perform public._log(me, 'admin_set_name_phone', null, null,
                      jsonb_build_object('name', v_name, 'removed', v_phone is null, 'account', v_user is not null));
  return v_phone;
end;
$$;

-- An approved account taking a name (signing in and choosing it, an admin linking it, a rename or approval)
-- takes the number waiting for that name, unless it has its own.
create function public._take_name_phone() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_phone text;
begin
  if new.display_name is not null and new.status = 'approved'
     and (tg_op = 'INSERT' or new.display_name is distinct from old.display_name or new.status is distinct from old.status) then
    delete from public.name_phones where public._same_name(name, new.display_name) returning phone into v_phone;
    if v_phone is not null and new.phone is null then
      new.phone := v_phone;
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_take_name_phone before insert or update of display_name, status on public.profiles
for each row execute function public._take_name_phone();

-- Names panel details, now with the names without an account that have a number waiting (added_phone).
drop function public.admin_name_details();
create function public.admin_name_details()
returns table (name text, has_phone boolean, has_push boolean, added_phone text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public._caller()).is_admin then
    raise exception 'admin_only';
  end if;
  return query
  select p.display_name, coalesce(p.phone, '') <> '',
         exists (select 1 from public.push_subscriptions s where s.user_id = p.id), null::text
  from public.profiles p
  where p.display_name is not null and p.status = 'approved'
  union all
  select n.name, true, false, n.phone
  from public.name_phones n
  where not exists (select 1 from public.profiles p
                     where p.status = 'approved' and public._same_name(p.display_name, n.name));
end;
$$;

-- Roster names with a phone, for approved members: the account's own phone, else the one an admin added.
create or replace function public.member_phones() returns table (name text, phone text)
language sql stable security definer set search_path = public as $$
  select p.display_name, p.phone
  from public.profiles p, public._caller() c
  where p.status = 'approved' and p.display_name is not null and p.phone is not null
  union all
  select n.name, n.phone
  from public.name_phones n, public._caller() c
  where not exists (select 1 from public.profiles p
                     where p.status = 'approved' and p.phone is not null and public._same_name(p.display_name, n.name))
  order by 1;
$$;

create or replace function public.admin_rename_name(p_from text, p_to text) returns integer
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
  -- The phone an admin added for the name follows it; on a merge, the number already on the target stays.
  if exists (select 1 from public.name_phones where public._same_name(name, v_to))
     and not public._same_name(v_from, v_to) then
    delete from public.name_phones where public._same_name(name, v_from);
  else
    update public.name_phones set name = v_to where public._same_name(name, v_from);
  end if;

  perform public._log(me, 'admin_rename_name', null, null,
                      jsonb_build_object('from', v_from, 'to', v_to, 'merged', v_merge, 'shifts', v_count,
                                         'shifts_renamed', true));
  return v_count;
end;
$$;


revoke execute on function public._norm_phone(text), public.admin_set_name_phone(text, text),
  public._take_name_phone(), public.admin_name_details() from public, anon;
grant execute on function public.admin_set_name_phone(text, text), public.admin_name_details() to authenticated;
