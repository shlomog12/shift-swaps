-- Acting for a roster name that has no account yet. There is no profile to act as, so every action runs
-- under the admin's own account with that roster name (and without admin rights): taking a shift puts the
-- name on it, a swap request is the name's, an offer is made in the name. The history records the admin
-- beside the name ("<admin> בשם <name>"). Once someone claims the name, acting for it uses their account.

alter table public.acting_as alter column target_id drop not null;
alter table public.acting_as add column target_name text;
alter table public.acting_as add constraint acting_as_one_target check (num_nonnulls(target_id, target_name) = 1);

create or replace function public._me() returns public.profiles
language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles := public._caller();
  a public.acting_as;
  t public.profiles;
begin
  if not p.is_admin then
    return p;
  end if;
  select * into a from public.acting_as where admin_id = p.id and since > now() - interval '12 hours';
  if a.admin_id is null then
    return p;
  end if;
  -- An account: its own, or the one that has since claimed the roster name.
  select pr.* into t from public.profiles pr
  where pr.status = 'approved'
    and (pr.id = a.target_id or (a.target_name is not null and public._same_name(pr.display_name, a.target_name)))
  limit 1;
  if t.id is not null then
    return t;
  end if;
  if a.target_name is null then
    return p;
  end if;
  -- No account: the admin's account, carrying the roster name, as a regular user.
  p.display_name := a.target_name;
  p.is_admin := false;
  return p;
end;
$$;

-- The admin is recorded beside the actor whenever the action was done for someone else, also when it ran
-- under the admin's own account for a name without one.
create or replace function public._log(p public.profiles, p_action text, p_night date, p_slot smallint,
                                       p_details jsonb default '{}') returns void
language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_id, actor_name, actor_email, action, night, slot, details, by_id, by_name)
  select p.id, p.display_name, p.email, p_action, p_night, p_slot, coalesce(p_details, '{}'),
         c.id, c.display_name
  from (select 1) one
  left join public.profiles c
    on c.id = auth.uid()
   and (c.id is distinct from p.id or not public._same_name(c.display_name, p.display_name)
        or (c.display_name is null) <> (p.display_name is null));
$$;

-- Choosing a user with an account clears a roster name chosen before.
create or replace function public.admin_act_as(p_user_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me     public.profiles := public._caller();
  target public.profiles;
begin
  perform public._require_admin(me);
  if p_user_id is null or p_user_id = me.id then
    delete from public.acting_as where admin_id = me.id;
    return null;
  end if;
  select * into target from public.profiles where id = p_user_id;
  if target.id is null or target.status <> 'approved' then
    raise exception 'user_not_found';
  end if;
  insert into public.acting_as (admin_id, target_id, target_name) values (me.id, target.id, null)
  on conflict (admin_id) do update set target_id = excluded.target_id, target_name = null, since = now();
  return target.id;
end;
$$;

-- Starts acting for a roster name nobody has claimed. Returns the name as it is on the roster.
create function public.admin_act_as_name(p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare
  me     public.profiles := public._caller();
  v_name text;
begin
  perform public._require_admin(me);
  select n.name into v_name from public.roster_names() n where public._same_name(n.name, btrim(p_name)) limit 1;
  if v_name is null then
    raise exception 'name_not_on_roster';
  end if;
  if exists (select 1 from public.profiles where public._same_name(display_name, v_name)) then
    raise exception 'name_has_account';
  end if;
  insert into public.acting_as (admin_id, target_id, target_name) values (me.id, null, v_name)
  on conflict (admin_id) do update set target_id = null, target_name = excluded.target_name, since = now();
  return v_name;
end;
$$;

-- The roster name the caller acts for without an account, or null.
create function public.my_act_as_name() returns text
language sql stable security definer set search_path = public as $$
  select a.target_name
  from public.acting_as a
  where a.admin_id = (public._caller()).id and (public._caller()).is_admin
    and a.target_name is not null and a.since > now() - interval '12 hours'
    and not exists (select 1 from public.profiles pr
                    where pr.status = 'approved' and public._same_name(pr.display_name, a.target_name));
$$;

-- The account the caller acts as: the chosen user, or whoever has since claimed the chosen roster name.
create or replace function public.my_act_as() returns uuid
language sql stable security definer set search_path = public as $$
  select pr.id
  from public.acting_as a
  join public.profiles pr
    on pr.status = 'approved'
   and (pr.id = a.target_id or (a.target_name is not null and public._same_name(pr.display_name, a.target_name)))
  where a.admin_id = (public._caller()).id and (public._caller()).is_admin
    and a.since > now() - interval '12 hours'
  limit 1;
$$;

revoke execute on function public.admin_act_as_name(text), public.my_act_as_name() from public, anon;
grant execute on function public.admin_act_as_name(text), public.my_act_as_name() to authenticated;
