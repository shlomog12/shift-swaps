-- Editing the roster directly: any approved user can record a swap that was already agreed outside the app,
-- also between other people (for example a three-way swap closed by one of the three), without the others
-- having to approve it. Everyone whose shifts changed gets a notice, the history keeps who did it, and the
-- editor can take the whole edit back. Asking for a swap and choosing among offers works as before.

-- Applies changes [{night, slot, from, to}] (one per shift) together or not at all, tells the people involved
-- and writes the history. `from` is who the caller saw on the shift: if it changed since, nothing is saved.
create function public._edit_roster(me public.profiles, p_changes jsonb, p_edit uuid, p_undo boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  c        record;
  s        public.shifts;
  v_actor  text := coalesce(me.display_name, 'אחראי מערכת');
  v_person text;
  v_gained text;
  v_lost   text;
begin
  -- In a fixed order, so two edits of the same shifts wait for each other instead of deadlocking.
  for c in
    select * from jsonb_to_recordset(p_changes) as x(night date, slot smallint, "from" text, "to" text)
    order by night, slot
  loop
    s := public._lock_shift(c.night, c.slot);
    perform public._require_future(c.night, c.slot);
    if s.assignee is distinct from c."from" then
      raise exception 'roster_changed';
    end if;
    perform public._assign(c.night, c.slot, c."to");
    perform public._log(me, 'roster_edit', c.night, c.slot,
                        jsonb_build_object('from', c."from", 'to', c."to", 'edit', p_edit, 'undo', p_undo));
  end loop;

  -- One notice per person, with everything that changed for them.
  for v_person in
    select distinct n
    from jsonb_to_recordset(p_changes) as x("from" text, "to" text), unnest(array[x."from", x."to"]) n
    where n is not null and not public._same_name(n, me.display_name)
  loop
    select string_agg(public._shift_label(x.night, x.slot), ', ' order by x.night, x.slot)
             filter (where public._same_name(x."to", v_person)),
           string_agg(public._shift_label(x.night, x.slot) || coalesce(' (עברה ל-' || x."to" || ')', ''), ', '
                      order by x.night, x.slot)
             filter (where public._same_name(x."from", v_person))
      into v_gained, v_lost
      from jsonb_to_recordset(p_changes) as x(night date, slot smallint, "from" text, "to" text);
    perform public._notify_name(
      v_person,
      case when p_undo then 'שינוי בסידור בוטל' else 'המשמרות שלך השתנו' end,
      v_actor || case when p_undo then ' ביטל/ה שינוי בסידור.' else ' עדכן/ה את הסידור.' end
        || coalesce(' עכשיו שלך: ' || v_gained || '.', '')
        || coalesce(' כבר לא שלך: ' || v_lost || '.', ''));
  end loop;
end;
$$;

-- Returns the id of the edit, for undo_roster_edit.
create function public.edit_roster(p_changes jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me        public.profiles := public._me();
  v_edit    uuid := gen_random_uuid();
  v_changes jsonb;
begin
  if not me.is_admin then
    perform public._require_named(me);
  end if;
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 50 then
    raise exception 'invalid_edit';
  end if;
  if (select count(*) <> count(distinct (x.night, x.slot)) or bool_or(x.night is null or x.slot is null)
      from jsonb_to_recordset(p_changes) as x(night date, slot smallint)) then
    raise exception 'invalid_edit';
  end if;
  -- Names as they are on the roster. A shift cannot be left without a guard here.
  select jsonb_agg(jsonb_build_object('night', x.night, 'slot', x.slot, 'from', x."from", 'to', n.name))
    into v_changes
    from jsonb_to_recordset(p_changes) as x(night date, slot smallint, "from" text, "to" text)
    left join lateral (
      select r.name from public.roster_names() r
      where public._same_name(r.name, public._clean_name(x."to")) limit 1) n on true;
  if exists (select 1 from jsonb_array_elements(v_changes) e where e ->> 'to' is null) then
    raise exception 'name_not_on_roster';
  end if;
  if exists (select 1 from jsonb_array_elements(v_changes) e where e ->> 'to' = e ->> 'from') then
    raise exception 'invalid_edit';
  end if;
  perform public._edit_roster(me, v_changes, v_edit, false);
  return v_edit;
end;
$$;

-- Puts back everyone an edit moved. Only the editor, once, and only while all its shifts are still as the
-- edit left them. Swap requests the edit closed are not reopened.
create function public.undo_roster_edit(p_edit uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me        public.profiles := public._me();
  v_changes jsonb;
begin
  select jsonb_agg(jsonb_build_object('night', a.night, 'slot', a.slot,
                                      'from', a.details ->> 'to', 'to', a.details ->> 'from'))
    into v_changes
    from public.audit_log a
   where a.action = 'roster_edit' and a.details ->> 'edit' = p_edit::text
     and a.details ->> 'undo' = 'false' and a.actor_id = me.id;
  if v_changes is null then
    raise exception 'edit_not_found';
  end if;
  if exists (select 1 from public.audit_log a
             where a.action = 'roster_edit' and a.details ->> 'edit' = p_edit::text
               and a.details ->> 'undo' = 'true') then
    raise exception 'edit_already_undone';
  end if;
  perform public._edit_roster(me, v_changes, p_edit, true);
end;
$$;

revoke execute on function public._edit_roster(public.profiles, jsonb, uuid, boolean),
  public.edit_roster(jsonb), public.undo_roster_edit(uuid) from public, anon, authenticated;
grant execute on function public.edit_roster(jsonb), public.undo_roster_edit(uuid) to authenticated;
