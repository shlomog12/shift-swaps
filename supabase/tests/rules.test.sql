-- Rule tests for the schema. Run with ./run.sh against a throwaway database.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null

create schema test;
grant usage on schema test to authenticated;

create function test.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_id::text, false);
$$;

create function test.expect_error(p_sql text, p_message text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like p_message || '%' then
      raise exception 'expected "%" from [%], got "%"', p_message, p_sql, sqlerrm;
    end if;
    return;
  end;
  raise exception 'expected "%" from [%], but it succeeded', p_message, p_sql;
end;
$$;

create function test.eq(p_actual anyelement, p_expected anyelement, p_what text) returns void
language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception '%: expected %, got %', p_what, p_expected, p_actual;
  end if;
end;
$$;

grant execute on all functions in schema test to authenticated;

-- Notices, as each person receives them (the in-app inbox; the app sends no e-mails).
create view test.mail as
  select p.email as to_email, n.title as subject, n.body, null::timestamptz as sent_at
  from public.notifications n join public.profiles p on p.id = n.user_id;
grant select on test.mail to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'd@example.com');

select test.eq((select count(*) from public.profiles), 4::bigint, 'profiles created on sign-up');
-- The migration approves existing users; new sign-ups below start as pending.
update public.profiles set status = 'pending';
update public.profiles set is_admin = true, status = 'approved', display_name = 'מנהל'
 where id = '00000000-0000-0000-0000-00000000000a';

-- Dates relative to today so the tests keep working.
create table test.d as
select (now() at time zone 'Asia/Jerusalem')::date + 10 as f1,
       (now() at time zone 'Asia/Jerusalem')::date + 11 as f2,
       (now() at time zone 'Asia/Jerusalem')::date - 3  as past;
grant select on test.d to authenticated;

set role authenticated;

-- Admin builds the roster.
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.eq(public.admin_add_nights((select f1 from test.d), (select f2 from test.d)), 4, 'empty nights created');
select test.eq(public.admin_import(jsonb_build_array(
  jsonb_build_object('night', (select f1 from test.d), 'slot1', '  בוסי ', 'slot2', 'חסן'),
  jsonb_build_object('night', (select past from test.d), 'slot1', null, 'slot2', 'חסן'))), 4, 'import changes');
select test.eq((select assignee from public.shifts where night = (select f1 from test.d) and slot = 1), 'בוסי', 'name trimmed');
select test.eq(public.admin_import(jsonb_build_array(
  jsonb_build_object('night', (select f1 from test.d), 'slot1', 'בוסי', 'slot2', 'חסן'))), 0, 're-import is a no-op');

-- Pending users see nothing and can do nothing.
select test.as_user('00000000-0000-0000-0000-00000000000b');
select test.eq((select count(*) from public.shifts), 0::bigint, 'pending user reads no shifts');
select test.eq((select count(*) from public.profiles), 1::bigint, 'pending user reads only own profile');
select test.eq((select status from public.profiles), 'pending', 'pending user sees own status');
select test.expect_error('select public.claim_name(''בוסי'')', 'not_approved');
select test.expect_error('select * from public.roster_names()', 'not_approved');
select test.expect_error('select public.admin_set_status(''00000000-0000-0000-0000-00000000000b'', ''approved'')', 'not_approved');

select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_set_status('00000000-0000-0000-0000-00000000000b', 'approved');
select public.admin_set_status('00000000-0000-0000-0000-00000000000c', 'approved');
select public.admin_set_status('00000000-0000-0000-0000-00000000000d', 'approved');
select test.expect_error('select public.admin_set_status(''00000000-0000-0000-0000-00000000000a'', ''rejected'')', 'cannot_change_self');

-- Names are picked from the roster only, so put the ones the tests use on it.
select public.admin_add_nights((select f1 + 40 from test.d), (select f1 + 41 from test.d));
select public.admin_set_assignee((select f1 + 40 from test.d), 1::smallint, 'דהן');
select public.admin_set_assignee((select f1 + 40 from test.d), 2::smallint, 'לוי');
select public.admin_set_assignee((select f1 + 41 from test.d), 1::smallint, 'לוי חדש');

-- B must pick a name first.
select test.as_user('00000000-0000-0000-0000-00000000000b');
select test.eq((select count(*) from public.shifts) > 0, true, 'approved user reads shifts');
select test.expect_error(format('select public.take_shift(%L, 1::smallint)', (select f2 from test.d)), 'choose_name_first');
select public.claim_name('בוסי');
select test.expect_error('select public.claim_name(''משהו אחר'')', 'name_already_chosen');
select test.expect_error('select public.admin_import(''[{"night":"2030-01-01"}]'')', 'admin_only');

-- C cannot take B's name.
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.expect_error('select public.claim_name(''לא ברשימה'')', 'name_not_on_roster');
select test.expect_error('select public.claim_name(''בוסי'')', 'name_taken');
select public.claim_name('דהן');

-- Swap: B asks, C and D offer, B approves C.
select test.as_user('00000000-0000-0000-0000-00000000000b');
select test.expect_error(format('select public.request_swap(%L, 2::smallint)', (select f1 from test.d)), 'not_your_shift');
select public.request_swap((select f1 from test.d), 1::smallint);
select test.expect_error(format('select public.offer_swap(%L, 1::smallint)', (select f1 from test.d)), 'already_assignee');

select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.expect_error(format('select public.offer_swap(%L, 2::smallint)', (select f1 from test.d)), 'no_swap_request');
select public.offer_swap((select f1 from test.d), 1::smallint) as c_offer \gset
select test.eq(public.offer_swap((select f1 from test.d), 1::smallint), :c_offer::bigint, 'offering twice returns the same offer');
select test.expect_error(format('select public.accept_offer(%s)', :c_offer), 'not_your_shift');

select test.as_user('00000000-0000-0000-0000-00000000000d');
select public.claim_name('לוי');
select public.offer_swap((select f1 from test.d), 1::smallint) as d_offer \gset

select test.as_user('00000000-0000-0000-0000-00000000000b');
select public.accept_offer(:c_offer);
select test.eq((select assignee from public.shifts where night = (select f1 from test.d) and slot = 1), 'דהן', 'shift handed over');
select test.eq((select swap_requested from public.shifts where night = (select f1 from test.d) and slot = 1), false, 'swap flag cleared');
select test.eq((select status from public.swap_offers where id = :d_offer), 'declined', 'other offer declined');
select test.expect_error(format('select public.accept_offer(%s)', :d_offer), 'offer_not_pending');

-- Taking open shifts, races and past shifts.
select test.as_user('00000000-0000-0000-0000-00000000000d');
select public.take_shift((select f2 from test.d), 1::smallint);
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.expect_error(format('select public.take_shift(%L, 1::smallint)', (select f2 from test.d)), 'shift_taken');
select test.expect_error(format('select public.take_shift(%L, 1::smallint)', (select past from test.d)), 'shift_in_past');
select test.expect_error('select public.take_shift(''2099-01-01'', 1::smallint)', 'shift_not_found');

-- Cancelling a request cancels its offers.
select test.as_user('00000000-0000-0000-0000-00000000000d');
select public.request_swap((select f2 from test.d), 1::smallint);
select test.as_user('00000000-0000-0000-0000-00000000000c');
select public.offer_swap((select f2 from test.d), 1::smallint) as c_offer2 \gset
select test.as_user('00000000-0000-0000-0000-00000000000d');
select public.cancel_swap_request((select f2 from test.d), 1::smallint);
select test.eq((select status from public.swap_offers where id = :c_offer2), 'cancelled', 'offer cancelled with request');

-- Withdrawing an offer.
select public.request_swap((select f2 from test.d), 1::smallint);
select test.as_user('00000000-0000-0000-0000-00000000000c');
select public.offer_swap((select f2 from test.d), 1::smallint) as c_offer3 \gset
select test.as_user('00000000-0000-0000-0000-00000000000b');
select test.expect_error(format('select public.withdraw_offer(%s)', :c_offer3), 'offer_not_found');
select test.as_user('00000000-0000-0000-0000-00000000000c');
select public.withdraw_offer(:c_offer3);

-- Direct writes and private columns are blocked.
select test.expect_error('update public.shifts set assignee = ''x''', 'permission denied');
select test.expect_error('insert into public.audit_log (action) values (''x'')', 'permission denied');
select test.expect_error('select email from public.profiles', 'permission denied');
select test.expect_error('select actor_email from public.audit_log', 'permission denied');
select test.expect_error('select * from public.email_outbox', 'permission denied');
select test.expect_error('select public._assign(''2030-01-01'', 1::smallint, ''x'')', 'permission denied');
select test.expect_error('select * from public.admin_list_users()', 'admin_only');

-- Admin tools.
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.eq((select count(*) from public.admin_list_users()), 4::bigint, 'admin sees users');
select test.expect_error('select public.admin_set_admin(''00000000-0000-0000-0000-00000000000a'', false)', 'last_admin');
select public.admin_set_admin('00000000-0000-0000-0000-00000000000b', true);
select test.expect_error('select public.admin_set_status(''00000000-0000-0000-0000-00000000000b'', ''rejected'')', 'admin_must_stay_approved');
select public.admin_set_user_name('00000000-0000-0000-0000-00000000000c', 'דהן משה', true);
select test.eq((select assignee from public.shifts where night = (select f1 from test.d) and slot = 1), 'דהן משה', 'rename moves shifts');
select public.admin_set_assignee((select f2 from test.d), 2::smallint, 'חדש');
select public.admin_set_assignee((select f2 from test.d), 1::smallint, '');
select test.eq((select assignee from public.shifts where night = (select f2 from test.d) and slot = 1), null::text, 'admin clears shift');
select test.eq((select swap_requested from public.shifts where night = (select f2 from test.d) and slot = 1), false, 'clearing drops request');
select test.eq(public.admin_delete_nights((select f2 from test.d), (select f2 from test.d)), 2, 'nights deleted');
select test.eq((select count(*) from public.roster_names() where name = 'חסן' and not claimed), 1::bigint, 'roster names');

reset role;
select test.eq((select count(*) from test.mail where to_email = 'b@example.com'), 3::bigint, 'b e-mails: approved, one per offer');
select test.eq((select count(*) from test.mail where to_email = 'c@example.com'), 3::bigint, 'c e-mails: approved, offer approved, request cancelled');
select test.eq((select count(*) from test.mail where to_email = 'd@example.com'), 4::bigint, 'd e-mails: approved, declined, two offers on own shift');

-- A new sign-up notifies the admins (A and B by now) and can be rejected.
insert into auth.users (id, email, raw_user_meta_data)
values ('00000000-0000-0000-0000-00000000000e', 'e@example.com', '{"full_name": "Eve Stranger"}');
select test.eq((select count(*) from test.mail where body like '%Eve Stranger%'), 0::bigint,
               'admins are told about a new user only if they asked (see the admin notices test)');
select test.eq((select count(*) from public.email_outbox), 0::bigint, 'no e-mails are queued');
select test.eq((select google_name from public.profiles where email = 'e@example.com'), 'Eve Stranger', 'google name stored');
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.eq((select status from public.admin_list_users() where email = 'e@example.com'), 'pending', 'admin sees pending user');
select public.admin_set_status('00000000-0000-0000-0000-00000000000e', 'rejected');
select test.as_user('00000000-0000-0000-0000-00000000000e');
select test.expect_error(format('select public.take_shift(%L, 2::smallint)', (select f1 from test.d)), 'not_approved');
select test.eq((select status from public.profiles), 'rejected', 'rejected user sees own status');
select test.eq((select count(*) from public.audit_log), 0::bigint, 'rejected user reads no history');
reset role;
select test.eq((select actor_email from public.audit_log where action = 'swap'), 'b@example.com', 'audit records actor');

-- An admin unlinks D from the name 'לוי': D's pending offer is cancelled and D picks a name again.
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000c');
select public.request_swap((select f1 from test.d), 1::smallint);
select test.as_user('00000000-0000-0000-0000-00000000000d');
select public.offer_swap((select f1 from test.d), 1::smallint);
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_set_user_name('00000000-0000-0000-0000-00000000000d', '', false);
select test.eq((select display_name from public.admin_list_users() where email = 'd@example.com'), null::text, 'name cleared');
select test.eq((select count(*) from public.swap_offers where volunteer_id = '00000000-0000-0000-0000-00000000000d'
                and status = 'pending'), 0::bigint, 'clearing a name cancels pending offers');
select test.eq((select count(*) from public.roster_names() where name = 'לוי' and claimed), 0::bigint, 'cleared name is free');
select test.eq((select details->>'from' from public.audit_log where action = 'admin_clear_user_name'), 'לוי', 'clear logged');
select test.as_user('00000000-0000-0000-0000-00000000000d');
select public.claim_name('לוי חדש');
reset role;

-- Deleting a user removes the account, the profile and their offers; signing in again starts over.
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.request_swap((select f1 from test.d), 2::smallint);
select test.as_user('00000000-0000-0000-0000-00000000000d');
select public.offer_swap((select f1 from test.d), 2::smallint);
select test.expect_error('select public.admin_delete_user(''00000000-0000-0000-0000-00000000000c'')', 'admin_only');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.expect_error('select public.admin_delete_user(''00000000-0000-0000-0000-00000000000a'')', 'cannot_change_self');
select test.expect_error('select public.admin_delete_user(''00000000-0000-0000-0000-00000000000b'')', 'cannot_delete_admin');
select public.admin_delete_user('00000000-0000-0000-0000-00000000000d');
select test.eq((select count(*) from public.admin_list_users() where email = 'd@example.com'), 0::bigint, 'user deleted');
select test.eq((select count(*) from public.swap_offers where night = (select f1 from test.d) and slot = 2), 0::bigint,
               'deleted user offers removed');
select test.eq((select details->>'user' from public.audit_log where action = 'delete_user'), 'לוי חדש', 'delete logged');
reset role;
select test.eq((select count(*) from auth.users where email = 'd@example.com'), 0::bigint, 'auth account removed');
select test.eq((select count(*) from test.mail where to_email = 'd@example.com' and sent_at is null), 0::bigint,
               'unsent e-mails dropped');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000d', 'd@example.com');
select test.eq((select status from public.profiles where email = 'd@example.com'), 'pending', 'returning user starts over');

-- Direct swap requests: C (דהן משה) asks B (בוסי) for a shift, in exchange or without.
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select (f1 + 2)::text as f3, (f1 + 3)::text as f4 from test.d \gset
select public.admin_add_nights(:'f3', :'f4');
select public.admin_set_assignee(:'f3', 1::smallint, 'בוסי');
select public.admin_set_assignee(:'f3', 2::smallint, 'דהן משה');
select public.admin_set_assignee(:'f4', 1::smallint, 'בוסי');
select public.admin_set_assignee(:'f4', 2::smallint, 'חסן');

select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.expect_error(format('select public.send_swap_request(%L, 2::smallint)', :'f3'), 'already_assignee');
select test.expect_error(format('select public.send_swap_request(%L, 1::smallint, %L, 1::smallint)', :'f3', :'f4'),
                         'not_your_shift');
select test.expect_error(format('select public.send_swap_request(%L, 1::smallint, %L, 1::smallint)', :'f3', (select past from test.d)),
                         'shift_in_past');
select public.send_swap_request(:'f3', 1::smallint, :'f3', 2::smallint) as r1 \gset
select test.expect_error(format('select public.send_swap_request(%L, 1::smallint)', :'f3'), 'request_exists');
select test.expect_error(format('select public.accept_swap_request(%s)', :r1), 'not_your_shift');
select public.send_swap_request(:'f4', 1::smallint) as r2 \gset

select test.as_user('00000000-0000-0000-0000-00000000000b');
select public.accept_swap_request(:r1);
select test.eq((select assignee from public.shifts where night = :'f3' and slot = 1), 'דהן משה', 'exchange: requester gets the shift');
select test.eq((select assignee from public.shifts where night = :'f3' and slot = 2), 'בוסי', 'exchange: owner gets the given shift');
select test.eq((select status from public.swap_requests where id = :r1), 'accepted', 'request accepted');
select test.expect_error(format('select public.accept_swap_request(%s)', :r1), 'request_not_pending');
select public.decline_swap_request(:r2);
select test.eq((select status from public.swap_requests where id = :r2), 'declined', 'request declined');

-- A request is cancelled when either shift changes hands; the requester can also withdraw.
select test.as_user('00000000-0000-0000-0000-00000000000c');
select public.send_swap_request(:'f4', 1::smallint, :'f3', 1::smallint) as r3 \gset
select public.send_swap_request(:'f4', 2::smallint) as r4 \gset
select public.withdraw_swap_request(:r4);
select test.eq((select status from public.swap_requests where id = :r4), 'cancelled', 'request withdrawn');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_set_assignee(:'f3', 1::smallint, 'חסן');
select test.eq((select status from public.swap_requests where id = :r3), 'cancelled', 'request cancelled when shift changes');
select test.as_user('00000000-0000-0000-0000-00000000000b');
select test.expect_error(format('select public.accept_swap_request(%s)', :r3), 'request_not_pending');
reset role;
select test.eq((select count(*) from test.mail where subject like '%מבקש/ת %את המשמרת שלך%'
                or subject like '%מבקש/ת להחליף%'), 3::bigint, 'owners told about requests (חסן has no account)');

-- Phones: anyone can add one; signed-in users (even pending ones) see admins who added one, and approved
-- members see everyone's.
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.eq(public.set_my_phone('050-765-4321'), '972507654321', 'any user can add a phone');
select test.eq(public.my_phone(), '972507654321', 'own phone read back');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.eq(public.set_my_phone('050-123-4567'), '972501234567', 'local number normalized');
select test.eq(public.set_my_phone('+972 50 123 4567'), '972501234567', 'international number normalized');
select test.expect_error('select public.set_my_phone(''12'')', 'invalid_phone');
select test.as_user('00000000-0000-0000-0000-00000000000b');
select test.eq(public.set_my_phone(''), null::text, 'empty clears the phone');
select test.as_user('00000000-0000-0000-0000-00000000000d');
select test.eq((select status from public.profiles), 'pending', 'D is pending');
select test.eq((select count(*) from public.admin_contacts()), 1::bigint, 'pending user sees admins with a phone');
select test.eq((select phone from public.admin_contacts()), '972501234567', 'admin phone listed');
select test.expect_error('select * from public.member_phones()', 'not_approved');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.eq((select count(*) from public.member_phones() where phone = '972507654321'), 1::bigint,
               'members see other members'' phones');
select test.as_user('00000000-0000-0000-0000-00000000000d');
select test.expect_error('select phone from public.profiles', 'permission denied');
reset role;

-- Calendar feed: a user's own token, the feed behind it, and replacing it.
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000d');
select test.expect_error('select public.my_calendar_token()', 'not_approved');
select test.as_user('00000000-0000-0000-0000-00000000000b');
select public.my_calendar_token() as cal_token \gset
select test.eq(length(:'cal_token'), 64, 'token is 64 characters');
select test.eq(public.my_calendar_token(), :'cal_token', 'same token on the next call');
select test.expect_error(format('select * from public.calendar_feed(%L)', :'cal_token'), 'permission denied');
select test.expect_error('select * from public.calendar_tokens', 'permission denied');
reset role;
select display_name as b_name from public.profiles where id = '00000000-0000-0000-0000-00000000000b' \gset
select test.eq(
  (select count(*) from public.calendar_feed(:'cal_token')),
  (select count(*) from public.shifts where lower(assignee) = lower(:'b_name')
     and night between current_date - 31 and current_date + 366),
  'feed lists the owner''s shifts');
select test.eq((select count(*) > 0 from public.calendar_feed(:'cal_token')), true, 'feed is not empty');
select test.eq(public.calendar_feed_owner(:'cal_token'), :'b_name', 'feed owner name');
select test.eq((select count(*) from public.calendar_feed('nope')), 0::bigint, 'unknown token lists nothing');
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000b');
select public.reset_calendar_token() as cal_token2 \gset
reset role;
select test.eq((select count(*) from public.calendar_feed(:'cal_token')), 0::bigint, 'old token stops working');
select test.eq((select count(*) > 0 from public.calendar_feed(:'cal_token2')), true, 'new token works');

-- Notes on swap requests, volunteering and direct offers.
reset role;
select display_name as b_name from public.profiles where id = '00000000-0000-0000-0000-00000000000b' \gset
select display_name as c_name from public.profiles where id = '00000000-0000-0000-0000-00000000000c' \gset
select (f1 + 20)::text as n1, (f1 + 21)::text as n2 from test.d \gset
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_add_nights(:'n1', :'n2');
select public.admin_set_assignee(:'n1', 1::smallint, :'b_name');
select public.admin_set_assignee(:'n2', 1::smallint, :'c_name');

select test.as_user('00000000-0000-0000-0000-00000000000b');
select test.expect_error(format('select public.request_swap(%L, 1::smallint, %L)', :'n1', repeat('א', 301)), 'note_too_long');
select public.request_swap(:'n1', 1::smallint, '  מוכן   להחליף ביום ה׳  ');
select test.eq((select swap_note from public.shifts where night = :'n1' and slot = 1), 'מוכן להחליף ביום ה׳',
               'request note stored, whitespace collapsed');
select public.request_swap(:'n1', 1::smallint, 'עדכון');
select test.eq((select swap_note from public.shifts where night = :'n1' and slot = 1), 'עדכון', 'note replaced');

select test.as_user('00000000-0000-0000-0000-00000000000c');
select public.offer_swap(:'n1', 1::smallint, 'יכול/ה רק עד 05:00') as noted_offer \gset
select test.eq((select note from public.swap_offers where id = :noted_offer), 'יכול/ה רק עד 05:00', 'offer note stored');
select public.send_swap_request(:'n1', 1::smallint, :'n2', 1::smallint, 'נוח לי יותר') as noted_request \gset
select test.eq((select note from public.swap_requests where id = :noted_request), 'נוח לי יותר', 'request note stored');
reset role;
select test.eq((select count(*) from test.mail where body like '%הערה: יכול/ה רק עד 05:00'), 1::bigint,
               'offer e-mail carries the note');
select test.eq((select count(*) from test.mail where body like '%הערה: נוח לי יותר'), 1::bigint,
               'direct offer e-mail carries the note');
set role authenticated;

select test.as_user('00000000-0000-0000-0000-00000000000b');
select public.cancel_swap_request(:'n1', 1::smallint);
select test.eq((select swap_note from public.shifts where night = :'n1' and slot = 1), null::text,
               'note cleared when the request is cancelled');
select public.request_swap(:'n1', 1::smallint);
select test.eq((select swap_note from public.shifts where night = :'n1' and slot = 1), null::text, 'no note is fine');
reset role;

-- A system admin: approved and made admin at once, with no roster name. Admin actions work; acting as a
-- guard (taking a shift) still needs a name.
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'system@example.com');
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_set_admin('00000000-0000-0000-0000-0000000000f1', true);
select test.as_user('00000000-0000-0000-0000-0000000000f1');
select test.eq((select status from public.profiles where id = '00000000-0000-0000-0000-0000000000f1'), 'approved',
               'making a pending user admin approves them');
select test.eq((select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000f1'), null::text,
               'system admin has no roster name');
select test.eq((select count(*) > 0 from public.admin_list_users()), true, 'system admin runs admin actions');
select test.expect_error(format('select public.take_shift(%L, 1::smallint)', (select f2 from test.d)), 'choose_name_first');
reset role;

-- The original roster: imports set it, swaps and takes do not, an admin edit only when asked.
reset role;
select display_name as b_name from public.profiles where id = '00000000-0000-0000-0000-00000000000b' \gset
select display_name as c_name from public.profiles where id = '00000000-0000-0000-0000-00000000000c' \gset
select (f1 + 60)::text as p1 from test.d \gset
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_import(jsonb_build_array(jsonb_build_object('night', :'p1', 'slot1', :'b_name', 'slot2', null)));
select test.eq((select planned_assignee from public.shifts where night = :'p1' and slot = 1), :'b_name', 'import sets the original');
select test.eq((select planned_assignee from public.shifts where night = :'p1' and slot = 2), null::text, 'open in the original');

select test.as_user('00000000-0000-0000-0000-00000000000c');
select public.take_shift(:'p1', 2::smallint);
select test.eq((select assignee from public.shifts where night = :'p1' and slot = 2), :'c_name', 'taken');
select test.eq((select planned_assignee from public.shifts where night = :'p1' and slot = 2), null::text,
               'taking a shift leaves the original');

select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_set_assignee(:'p1', 1::smallint, :'c_name');
select test.eq((select planned_assignee from public.shifts where night = :'p1' and slot = 1), :'b_name',
               'an admin edit leaves the original by default');
select public.admin_set_assignee(:'p1', 1::smallint, 'מישהו אחר', true);
select test.eq((select planned_assignee from public.shifts where night = :'p1' and slot = 1), 'מישהו אחר',
               'an admin edit can update the original');
select test.eq(public.admin_set_plan(jsonb_build_array(jsonb_build_object('night', :'p1', 'slot', 1, 'name', :'b_name'),
                                                       jsonb_build_object('night', :'p1', 'slot', 2, 'name', null))),
               1, 'set plan counts only changes');
select test.eq((select planned_assignee from public.shifts where night = :'p1' and slot = 1), :'b_name', 'plan restored');

select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.expect_error('select public.admin_set_plan(''[]'')', 'admin_only');
reset role;

-- Acting as another user: actions run as them, the history names both, only admins can, and it stops.
reset role;
select '00000000-0000-0000-0000-00000000000c' as t_id \gset
select '00000000-0000-0000-0000-00000000000b' as b_id \gset
select (f1 + 62)::text as p2 from test.d \gset
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_import(jsonb_build_array(jsonb_build_object('night', :'p2', 'slot1', null, 'slot2', null)));
select test.eq(public.admin_act_as(:'t_id'), :'t_id'::uuid, 'acting as c');
select test.eq(public.my_act_as(), :'t_id'::uuid, 'acting state is readable');
select test.eq((select count(*) > 0 from public.admin_list_users()), true, 'user list still works while acting');
select test.expect_error('select public.admin_set_plan(''[]'')', 'admin_only');
select public.take_shift(:'p2', 1::smallint);
select test.eq((select assignee from public.shifts where night = :'p2' and slot = 1), :'c_name', 'taken in c''s name');
select test.eq((select actor_id::text || '/' || by_id::text from public.audit_log where action = 'take'
                and night = :'p2' order by id desc limit 1),
               :'t_id' || '/00000000-0000-0000-0000-00000000000a', 'history names c and the admin');
select test.eq(public.admin_act_as(null), null::uuid, 'stop acting');
select test.eq(public.my_act_as(), null::uuid, 'no longer acting');
select public.admin_set_plan('[]');
select public.take_shift(:'p2', 2::smallint);
select test.eq((select by_id from public.audit_log where action = 'take' and night = :'p2' and slot = 2),
               null::uuid, 'own actions have no "by"');

select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.expect_error(format('select public.admin_act_as(%L)', :'b_id'), 'admin_only');
reset role;

-- History privacy: a user reads only entries about them, an admin reads all.
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.eq((select count(*) from public.audit_log
                where not (actor_id is not distinct from '00000000-0000-0000-0000-00000000000c'
                           or by_id is not distinct from '00000000-0000-0000-0000-00000000000c'
                           or exists (select 1 from jsonb_each_text(details) d
                                      where d.key in ('assignee', 'from', 'to', 'requester', 'volunteer', 'owner', 'user')
                                        and lower(d.value) = lower(:'c_name')))),
               0::bigint, 'a user reads only entries about them');
select test.eq((select count(*) > 0 from public.audit_log where action = 'take' and night = :'p2' and slot = 1),
               true, 'a user reads what an admin did for them');
select test.eq((select count(*) from public.audit_log where action = 'import'), 0::bigint,
               'a user does not read roster imports');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.eq((select count(*) > 0 from public.audit_log where action = 'import'), true, 'an admin reads everything');
reset role;

-- Paid swaps: an amount on a request is kept with the offer; accepting records nothing (the people settle
-- it themselves), and only an admin approving for the owner tells the owner what was agreed.
reset role;
select display_name as b_name from public.profiles where id = '00000000-0000-0000-0000-00000000000b' \gset
select display_name as c_name from public.profiles where id = '00000000-0000-0000-0000-00000000000c' \gset
select (f1 + 70)::text as m1, (f1 + 71)::text as m2 from test.d \gset
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_add_nights(:'m1', :'m2');
select public.admin_set_assignee(:'m1', 1::smallint, :'b_name');
select public.admin_set_assignee(:'m2', 1::smallint, :'b_name');
select public.admin_set_assignee(:'m2', 2::smallint, :'c_name');

select test.as_user('00000000-0000-0000-0000-00000000000b');
select test.expect_error(format('select public.request_swap(%L, 1::smallint, null, 600)', :'m1'), 'invalid_price');
select public.request_swap(:'m1', 1::smallint, null, 250);
select test.eq((select swap_price from public.shifts where night = :'m1' and slot = 1), 250, 'request carries the amount');

select test.as_user('00000000-0000-0000-0000-00000000000c');
select public.offer_swap(:'m1', 1::smallint) as paid_offer \gset
select test.eq((select price from public.swap_offers where id = :paid_offer), 250, 'offer keeps the amount');
select test.expect_error(format('select public.send_swap_request(%L, 1::smallint, %L, 2::smallint, null, 100)', :'m2', :'m2'),
                         'price_with_exchange');

select test.as_user('00000000-0000-0000-0000-00000000000b');
select public.accept_offer(:paid_offer);
select test.eq((select assignee from public.shifts where night = :'m1' and slot = 1), :'c_name', 'paid swap accepted');
select test.eq((select swap_price from public.shifts where night = :'m1' and slot = 1), null::integer,
               'the amount is cleared with the request');

-- A direct offer with an amount, approved by an admin for the owner: the owner hears what was agreed.
select test.as_user('00000000-0000-0000-0000-00000000000c');
select public.send_swap_request(:'m2', 1::smallint, null, null, null, 120) as paid_req \gset
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.accept_swap_request(:paid_req);
reset role;
select test.eq((select count(*) from public.swap_payments), 0::bigint, 'no payment records');
select test.eq((select count(*) from test.mail where subject = 'סוכם תשלום של ₪120 ל-' || :'c_name'), 1::bigint,
               'the owner is told when an admin approved');
select test.eq((select count(*) from test.mail where subject like 'סוכם תשלום של ₪250%'), 0::bigint,
               'no notice when the owner approved');

-- Phone notifications: devices subscribe, notices are queued for subscribed users, reminders the evening
-- before a shift.
reset role;
select display_name as b_name from public.profiles where id = '00000000-0000-0000-0000-00000000000b' \gset
select display_name as c_name from public.profiles where id = '00000000-0000-0000-0000-00000000000c' \gset
select (f1 + 80)::text as q1 from test.d \gset
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.expect_error('select public.send_test_push()', 'no_push_device');
select test.expect_error('select public.save_push_subscription(''http://x'', ''k'', ''a'')', 'invalid_subscription');
select public.save_push_subscription('https://push.example/c1', 'key-c', 'auth-c');
select public.save_push_subscription('https://push.example/c1', 'key-c2', 'auth-c2');
select test.eq((select devices from public.my_push_settings()), 1, 'one device, updated in place');
select public.send_test_push();
select test.as_user('00000000-0000-0000-0000-00000000000b');
select public.save_push_subscription('https://push.example/b1', 'key-b', 'auth-b');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_add_nights(:'q1', :'q1');
select public.admin_set_assignee(:'q1', 1::smallint, :'b_name');
select test.as_user('00000000-0000-0000-0000-00000000000b');
select public.request_swap(:'q1', 1::smallint);
select test.as_user('00000000-0000-0000-0000-00000000000c');
select public.offer_swap(:'q1', 1::smallint) as push_offer \gset
select test.as_user('00000000-0000-0000-0000-00000000000b');
select public.accept_offer(:push_offer);
reset role;
select test.eq((select count(*) from public.push_outbox where user_id = '00000000-0000-0000-0000-00000000000c'
                and title = 'התראת בדיקה'), 1::bigint, 'test push queued');
select test.eq((select count(*) from public.push_outbox where user_id = '00000000-0000-0000-0000-00000000000b'
                and title like '%מוכן/ה לקחת את המשמרת שלך%'), 1::bigint, 'owner pushed about the volunteer');
select test.eq((select count(*) from public.push_outbox where user_id = '00000000-0000-0000-0000-00000000000c'
                and title like 'החילוף אושר%'), 1::bigint, 'volunteer pushed about the approval');
select test.eq((select count(*) from public.push_outbox where user_id = '00000000-0000-0000-0000-00000000000a'), 0::bigint,
               'no push without a device');

-- Tonight's shift (dated tomorrow) gets a reminder; turning reminders off stops it.
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_add_nights((now() at time zone 'Asia/Jerusalem')::date + 1,
                               (now() at time zone 'Asia/Jerusalem')::date + 1);
select public.admin_set_assignee((now() at time zone 'Asia/Jerusalem')::date + 1, 2::smallint, :'c_name');
reset role;
select test.eq(public.queue_shift_reminders() >= 1, true, 'reminder queued');
select test.eq((select count(*) > 0 from public.push_outbox where user_id = '00000000-0000-0000-0000-00000000000c'
                and title = 'תזכורת: משמרת הלילה' and url like './?shift=%_2'), true, 'reminder links the shift');
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000c');
select public.set_push_reminders(false);
select test.eq((select reminders from public.my_push_settings()), false, 'reminders off');
reset role;
delete from public.push_outbox where title = 'תזכורת: משמרת הלילה';
select test.eq(public.queue_shift_reminders(), 0, 'no reminder when turned off');

-- In-app inbox: every notice is kept for the person, read or not, even without phone notifications.
reset role;
delete from public.push_subscriptions where user_id = '00000000-0000-0000-0000-00000000000b';
select public._notify_id('00000000-0000-0000-0000-00000000000b', 'הודעת בדיקה לתיבה', 'גוף');
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000b');
select test.eq((select count(*) from public.my_notifications() where title = 'הודעת בדיקה לתיבה' and read_at is null),
               1::bigint, 'notice in the inbox without a device');
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.eq((select count(*) from public.my_notifications() where title = 'הודעת בדיקה לתיבה'), 0::bigint,
               'others do not see it');
select test.as_user('00000000-0000-0000-0000-00000000000b');
select public.mark_notifications_read();
select test.eq((select count(*) from public.my_notifications() where read_at is null), 0::bigint, 'marked read');
select test.expect_error('select * from public.notifications', 'permission denied');
reset role;

-- Technical support: one admin, set by an admin; members see the contact and the phone from the profile.
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.expect_error('select public.admin_set_support(''00000000-0000-0000-0000-00000000000a'')', 'admin_only');
select test.eq((select count(*) from public.support_contact()), 0::bigint, 'no contact yet');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.expect_error('select public.admin_set_support(''00000000-0000-0000-0000-00000000000c'')', 'support_must_be_admin');
select public.set_my_phone('050-1112233');
select public.admin_set_support('00000000-0000-0000-0000-00000000000a');
select public.admin_set_support('00000000-0000-0000-0000-00000000000b');
select public.admin_set_support('00000000-0000-0000-0000-00000000000a');
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.eq((select count(*) from public.support_contact()), 1::bigint, 'one contact');
select test.eq((select phone from public.support_contact()), '972501112233', 'contact phone from the profile');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_set_support(null);
select test.eq((select count(*) from public.support_contact()), 0::bigint, 'cleared');
reset role;

-- Acting for a roster name with no account: actions carry the name, the history names the admin, no admin
-- rights meanwhile, and names with an account or not on the roster are refused.
reset role;
select (f1 + 64)::text as p3 from test.d \gset
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_import(jsonb_build_array(jsonb_build_object('night', :'p3', 'slot1', 'נועם חדש', 'slot2', null)));
select test.expect_error('select public.admin_act_as_name(''אין כזה שם'')', 'name_not_on_roster');
select test.expect_error(format('select public.admin_act_as_name(%L)', :'c_name'), 'name_has_account');
select test.eq(public.admin_act_as_name('נועם חדש'), 'נועם חדש', 'acting for an unclaimed name');
select test.eq(public.my_act_as_name(), 'נועם חדש', 'the name is readable');
select test.eq(public.my_act_as(), null::uuid, 'no account to act as');
select test.expect_error('select public.admin_set_plan(''[]'')', 'admin_only');
select public.take_shift(:'p3', 2::smallint);
select test.eq((select assignee from public.shifts where night = :'p3' and slot = 2), 'נועם חדש', 'taken in the name');
select test.eq((select actor_name || '/' || by_id::text from public.audit_log where action = 'take'
                and night = :'p3' order by id desc limit 1),
               'נועם חדש/00000000-0000-0000-0000-00000000000a', 'history names the admin beside the name');
select public.request_swap(:'p3', 1::smallint);
select test.eq((select swap_requested from public.shifts where night = :'p3' and slot = 1), true, 'swap request in the name');
select test.eq(public.admin_act_as(null), null::uuid, 'stop acting');
select test.eq(public.my_act_as_name(), null::text, 'no longer acting for the name');
reset role;

-- An admin volunteers / offers for a name with no account; when the owner accepts, the shift goes to that
-- name (not to the admin).
reset role;
select (f1 + 66)::text as p4 from test.d \gset
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_import(jsonb_build_array(jsonb_build_object('night', :'p4', 'slot1', :'b_name', 'slot2', :'b_name')));
select test.as_user('00000000-0000-0000-0000-00000000000b');
select public.request_swap(:'p4', 1::smallint);
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_act_as_name('נועם חדש');
select public.offer_swap(:'p4', 1::smallint) as unreg_offer \gset
select public.send_swap_request(:'p4', 2::smallint) as unreg_req \gset
select public.admin_act_as(null);
select test.as_user('00000000-0000-0000-0000-00000000000b');
select public.accept_offer(:unreg_offer);
select test.eq((select assignee from public.shifts where night = :'p4' and slot = 1), 'נועם חדש',
               'accepted offer goes to the name, not the admin');
select public.accept_swap_request(:unreg_req);
select test.eq((select assignee from public.shifts where night = :'p4' and slot = 2), 'נועם חדש',
               'accepted request goes to the name');
reset role;

-- Google Calendar from the server: a change to a shift queues one sync per connected person; the tokens are
-- out of everyone's reach; the status is readable by its owner.
reset role;
insert into public.gcal_links (user_id, refresh_token, google_email)
values ('00000000-0000-0000-0000-00000000000c', 'secret-refresh', 'c@gmail.example');
select (f1 + 68)::text as g1 from test.d \gset
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_import(jsonb_build_array(jsonb_build_object('night', :'g1', 'slot1', :'c_name', 'slot2', :'b_name')));
select public.admin_set_assignee(:'g1', 2::smallint, :'c_name');
reset role;
select test.eq((select count(*) from public.gcal_outbox where user_id = '00000000-0000-0000-0000-00000000000c'
                and started_at is null), 1::bigint, 'one waiting sync per person');
select test.eq((select count(*) from public.gcal_outbox where user_id = '00000000-0000-0000-0000-00000000000b'),
               0::bigint, 'nothing for people who did not connect');
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.eq((select connected from public.my_gcal_status()), true, 'status: connected');
select test.eq((select google_email from public.my_gcal_status()), 'c@gmail.example', 'status: which account');
select test.expect_error('select * from public.gcal_links', 'permission denied');
select test.expect_error('select * from public.gcal_outbox', 'permission denied');
select test.as_user('00000000-0000-0000-0000-00000000000b');
select test.eq((select connected from public.my_gcal_status()), false, 'status: not connected');
select test.expect_error(format('select * from public.gcal_user_shifts(%L)', '00000000-0000-0000-0000-00000000000c'),
                         'permission denied');
reset role;

-- The daily calendar sync queues one row per connected person, never a second waiting one.
reset role;
select public.queue_gcal_all();
select test.eq((select count(*) from public.gcal_outbox where started_at is null), 1::bigint, 'one waiting row per person');
update public.gcal_outbox set started_at = now(), done_at = now();
select test.eq(public.queue_gcal_all(), 1, 'queued again once the last one ran');

-- Admin notices: a new user waiting for approval reaches only admins who turned it on, and opens the admin tab.
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.expect_error('select public.set_admin_notify(true)', 'admin_only');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.eq((select new_users from public.my_admin_notify()), false, 'off by default');
select public.set_admin_notify(true);
select test.eq((select new_users from public.my_admin_notify()), true, 'turned on');
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e9', 'newbie@example.com');
select test.eq((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-00000000000a'
                and title = 'משתמש חדש ממתין לאישור' and url = './?tab=admin'), 1::bigint, 'admin who asked is told');
select test.eq((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-00000000000b'
                and title = 'משתמש חדש ממתין לאישור'), 0::bigint, 'admin who did not ask is not');

-- A sync request nobody picked up does not block later ones, and the daily job closes it.
reset role;
update public.gcal_outbox set started_at = now(), done_at = now();
insert into public.gcal_outbox (user_id, created_at)
values ('00000000-0000-0000-0000-00000000000c', now() - interval '1 hour');
select public._gcal_queue_name(:'c_name');
select test.eq((select count(*) from public.gcal_outbox where started_at is null), 2::bigint,
               'a stuck request does not block a new one');
select public._gcal_queue_name(:'c_name');
select test.eq((select count(*) from public.gcal_outbox where started_at is null), 2::bigint,
               'a fresh one still does');
select public.queue_gcal_all();
select test.eq((select count(*) from public.gcal_outbox where error = 'stale: never picked up'), 1::bigint,
               'the daily job closes the stuck one');

-- Renaming a roster name everywhere, also one nobody signed in with, and merging two names into one.
reset role;
insert into public.shifts (night, slot, assignee, planned_assignee) values
  ((select f1 from test.d) + 400, 1, 'משה', 'משה'),
  ((select f1 from test.d) + 400, 2, 'משה כהן', 'משה כהן'),
  ((select f1 from test.d) + 401, 1, 'אהרן', 'משה כהן'),
  ((select f1 from test.d) + 402, 1, 'שם שגוי', 'שם שגוי');
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.expect_error('select public.admin_rename_name(''משה כהן'', ''משה'')', 'admin_only');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.expect_error('select public.admin_rename_name(''משה כהן'', ''מ'')', 'invalid_name');
select test.eq(public.admin_rename_name('משה כהן', 'משה'), 2, 'merge: shifts with the name, current or original');
select test.eq((select count(*) from public.shifts where assignee = 'משה כהן' or planned_assignee = 'משה כהן'), 0::bigint,
               'the merged name is gone');
select test.eq((select planned_assignee from public.shifts where night = (select f1 from test.d) + 401 and slot = 1), 'משה',
               'the original roster follows');
select test.eq((select assignee from public.shifts where night = (select f1 from test.d) + 401 and slot = 1), 'אהרן',
               'someone else on the shift now stays');
select test.eq((select count(*) from public.roster_names() where name = 'משה כהן'), 0::bigint, 'off the roster names');
select test.eq((select (details ->> 'merged')::boolean from public.audit_log where action = 'admin_rename_name'
                order by id desc limit 1), true, 'recorded as a merge');
select test.eq(public.admin_rename_name('שם שגוי', 'שם נכון'), 1, 'rename to a new name');
select test.eq((select (details ->> 'merged')::boolean from public.audit_log where action = 'admin_rename_name'
                order by id desc limit 1), false, 'recorded as a rename');
select test.eq(public.admin_rename_name('שם נכון', 'שם נכון'), 0, 'the same name: nothing to do');
-- A name with an account: the account follows. Two accounts cannot be merged.
select display_name as c_name from public.profiles where id = '00000000-0000-0000-0000-00000000000c' \gset
select display_name as b_name from public.profiles where id = '00000000-0000-0000-0000-00000000000b' \gset
select test.expect_error(format('select public.admin_rename_name(%L, %L)', :'c_name', :'b_name'), 'both_registered');
select public.admin_rename_name(:'c_name', 'שם חדש לסי');
select test.eq((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000000c'), 'שם חדש לסי',
               'the account is renamed too');
select test.eq((select count(*) from public.shifts where lower(assignee) = lower(:'c_name')), 0::bigint,
               'no shift keeps the old name');
select public.admin_rename_name('שם חדש לסי', :'c_name');

-- ---- Assistants signed in through OAuth may only read (the Data API's pre-request check). ----
reset role;
create function test.request(p_method text, p_claims text) returns void language plpgsql as $$
begin
  perform set_config('request.method', p_method, true);
  perform set_config('request.jwt.claims', p_claims, true);
  perform public.check_request();
end;
$$;
select test.request('POST', '{"sub": "u", "role": "authenticated"}');            -- the app: anything goes
select test.request('PATCH', '{"sub": "u", "role": "authenticated"}');
select test.request('POST', '');                                                -- no token
select test.request('POST', 'not json');
select test.request('GET', '{"sub": "u", "client_id": "assistant"}');           -- an assistant reads
select test.request('HEAD', '{"sub": "u", "client_id": "assistant"}');
select test.expect_error('select test.request(''POST'', ''{"sub": "u", "client_id": "assistant"}'')', '%oauth_read_only');
select test.expect_error('select test.request(''PATCH'', ''{"sub": "u", "client_id": "assistant"}'')', '%oauth_read_only');
select test.expect_error('select test.request(''DELETE'', ''{"sub": "u", "client_id": "assistant"}'')', '%oauth_read_only');
select set_config('request.method', '', false), set_config('request.jwt.claims', '', false);

-- ---- Guard reminders: each admin's own time and message; the notice opens the WhatsApp screen. ----
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.eq((select count(*) from public.my_guard_reminder()), 0::bigint, 'not an admin: no settings');
select test.expect_error('select public.set_guard_reminder(true, ''20:00'', ''x'')', 'admin_only');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.eq((select enabled from public.my_guard_reminder()), false, 'off until turned on');
select test.expect_error('select public.set_guard_reminder(true, ''25:99'', ''x'')', 'invalid_time');
select public.set_guard_reminder(true, '20:00', 'היי {שם}, שמירה {לילה} {שעות}');
select test.eq((select send_time from public.my_guard_reminder()), '20:00', 'time saved');
select test.eq((select template from public.my_guard_reminder()), 'היי {שם}, שמירה {לילה} {שעות}', 'message saved');
reset role;
update public.guard_reminders set last_sent_on = null;
delete from public.notifications;
-- A night of its own, dated g (today + 40): the evening before it is g - 1.
insert into public.shifts (night, slot, assignee) values
  ((select f1 + 30 from test.d), 1, 'שומר א'), ((select f1 + 30 from test.d), 2, 'שומר ב');
create function test.israel(p_day date, p_time text) returns timestamptz language sql as $$
  select (p_day + p_time::time) at time zone 'Asia/Jerusalem';
$$;
select test.eq(public.queue_guard_reminders(test.israel((select f1 + 29 from test.d), '19:55')), 0, 'not yet');
select test.eq(public.queue_guard_reminders(test.israel((select f1 + 29 from test.d), '20:02')), 1, 'its time came');
select test.eq((select url from public.notifications order by id desc limit 1),
               './?remind=' || to_char((select f1 + 30 from test.d), 'YYYY-MM-DD'), 'opens the reminder screen for that night');
select test.eq((select body like '%שומר א ו־שומר ב%' from public.notifications order by id desc limit 1), true, 'names the guards');
select test.eq(public.queue_guard_reminders(test.israel((select f1 + 29 from test.d), '20:07')), 0, 'once a day');
-- A morning time is about the coming night too; after midnight, about the night under way.
update public.guard_reminders set send_time = '07:00', last_sent_on = null;
select test.eq(public.queue_guard_reminders(test.israel((select f1 + 29 from test.d), '07:03')), 1, 'morning reminder');
select test.eq((select url from public.notifications order by id desc limit 1),
               './?remind=' || to_char((select f1 + 30 from test.d), 'YYYY-MM-DD'), 'the coming night');
update public.guard_reminders set send_time = '00:30', last_sent_on = null;
select test.eq(public.queue_guard_reminders(test.israel((select f1 + 30 from test.d), '00:31')), 1, 'after midnight');
select test.eq((select url from public.notifications order by id desc limit 1),
               './?remind=' || to_char((select f1 + 30 from test.d), 'YYYY-MM-DD'), 'the night under way');
-- Missed by more than an hour (e.g. the job did not run): skipped rather than late.
update public.guard_reminders set send_time = '20:00', last_sent_on = null;
select test.eq(public.queue_guard_reminders(test.israel((select f1 + 29 from test.d), '21:10')), 0, 'too late');
-- No shifts that night: nothing to send.
update public.guard_reminders set last_sent_on = null;
select test.eq(public.queue_guard_reminders(test.israel((select f1 + 35 from test.d), '20:01')), 0, 'no guards');
-- Turned off, or no longer an admin: nothing.
update public.guard_reminders set enabled = false, last_sent_on = null;
select test.eq(public.queue_guard_reminders(test.israel((select f1 + 29 from test.d), '20:01')), 0, 'turned off');
-- Saving a time already past today waits for tomorrow.
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000a');
select public.set_guard_reminder(true, '00:00', '');
reset role;
select test.eq((select last_sent_on from public.guard_reminders),
               (now() at time zone 'Asia/Jerusalem')::date, 'a past time starts tomorrow');
delete from public.guard_reminders;
delete from public.shifts where night = (select f1 + 30 from test.d);

-- ---- Names panel details: admins only, yes/no per name. ----
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.expect_error('select public.admin_name_details()', 'admin_only');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.eq((select count(*) > 0 from public.admin_name_details()), true, 'admin sees the names');
select test.eq((select count(*) from public.admin_name_details() where name is null), 0::bigint, 'only named accounts');
reset role;

-- ---- Phones for names without an account: admins set them, members get them for WhatsApp. ----
reset role;
select display_name as a_name from public.profiles where id = '00000000-0000-0000-0000-00000000000a' \gset
select display_name as c_name from public.profiles where id = '00000000-0000-0000-0000-00000000000c' \gset
set role authenticated;
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.expect_error('select public.admin_set_name_phone(''עוד לא נרשם'', ''0521112233'')', 'admin_only');
select test.expect_error('select * from public.name_phones', 'permission denied');
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.expect_error('select public.admin_set_name_phone(''עוד לא נרשם'', ''123'')', 'invalid_phone');
select test.eq(public.admin_set_name_phone('עוד לא נרשם', '052-111-2233'), '972521112233', 'stored in international form');
select test.eq(public.admin_set_name_phone('עוד לא נרשם', '+972 52 111 2244'), '972521112244', 'set again replaces it');
select test.eq((select added_phone from public.admin_name_details() where name = 'עוד לא נרשם'), '972521112244',
               'the names panel shows the number waiting for the name');
select test.eq((select count(*) from public.admin_name_details() where name = 'עוד לא נרשם'), 1::bigint, 'once');
select test.as_user('00000000-0000-0000-0000-00000000000c');
select test.eq((select phone from public.member_phones() where name = 'עוד לא נרשם'), '972521112244',
               'members get the number for WhatsApp');
-- A name with an account: the number goes into the account.
select test.as_user('00000000-0000-0000-0000-00000000000a');
select test.eq(public.admin_set_name_phone(:'c_name', ''), null::text, 'clears an account''s phone');
select test.eq((select has_phone from public.admin_name_details() where name = :'c_name'), false, 'C has no phone now');
-- The account takes the name: the waiting number moves into it.
select public.admin_rename_name(:'c_name', 'עוד לא נרשם');
select test.eq((select has_phone from public.admin_name_details() where name = 'עוד לא נרשם'), true, 'moved into the account');
select test.eq((select added_phone from public.admin_name_details() where name = 'עוד לא נרשם'), null::text,
               'and left the waiting list');
select test.eq((select count(*) from public.member_phones() where name = 'עוד לא נרשם'), 1::bigint, 'one number per name');
select test.eq(public.admin_set_name_phone('עוד לא נרשם', '0529998877'), '972529998877', 'an admin can change it in the account');
select public.admin_rename_name('עוד לא נרשם', :'c_name');
-- An account with its own number keeps it.
select public.admin_set_name_phone('שם שמחכה', '0521110000');
select public.admin_rename_name(:'c_name', 'שם שמחכה');
select test.eq((select phone from public.member_phones() where name = 'שם שמחכה'), '972529998877', 'the account''s own number stays');
select test.eq((select count(*) from public.admin_name_details() where added_phone is not null), 0::bigint,
               'the waiting number is dropped');
select public.admin_rename_name('שם שמחכה', :'c_name');
-- A rename of a name without an account takes its number along.
select public.admin_set_name_phone('עוד לא נרשם', '0521112244');
select public.admin_rename_name('עוד לא נרשם', 'נרשם בשם אחר');
select test.eq((select name from public.admin_name_details() where added_phone is not null), 'נרשם בשם אחר',
               'the number follows a rename');
select test.eq(public.admin_set_name_phone('נרשם בשם אחר', ''), null::text, 'empty removes it');
select test.eq((select count(*) from public.admin_name_details() where added_phone is not null), 0::bigint, 'removed');
reset role;

-- ---- Editing the roster directly: a three-way swap recorded by one of the three. ----
insert into public.shifts (night, slot, assignee, planned_assignee) values
  ((select f1 + 50 from test.d), 1, 'משולש א', 'משולש א'), ((select f1 + 51 from test.d), 2, 'משולש ב', 'משולש ב'),
  ((select f1 + 52 from test.d), 1, 'משולש ג', 'משולש ג'), ((select f1 + 52 from test.d), 2, null, null);
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'e1@example.com'), ('00000000-0000-0000-0000-0000000000e2', 'e2@example.com'),
  ('00000000-0000-0000-0000-0000000000e3', 'e3@example.com'), ('00000000-0000-0000-0000-0000000000e4', 'e4@example.com');
update public.profiles p set status = 'approved', display_name = v.name
  from (values ('e1@example.com', 'משולש א'), ('e2@example.com', 'משולש ב'), ('e3@example.com', 'משולש ג')) v(email, name)
 where p.email = v.email;
delete from public.notifications;
create function test.change(p_day integer, p_slot integer, p_from text, p_to text) returns jsonb language sql as $$
  select jsonb_build_object('night', (select f1 + p_day from test.d), 'slot', p_slot, 'from', p_from, 'to', p_to);
$$;
create function test.on_shift(p_day integer, p_slot integer) returns text language sql as $$
  select assignee from public.shifts where night = (select f1 + p_day from test.d) and slot = p_slot;
$$;
grant execute on all functions in schema test to authenticated;
set role authenticated;
select test.as_user('00000000-0000-0000-0000-0000000000e4');
select test.expect_error('select public.edit_roster(jsonb_build_array(test.change(50, 1, ''משולש א'', ''משולש ב'')))', 'not_approved');
-- B has an open request with a volunteer: the edit closes it.
select test.as_user('00000000-0000-0000-0000-0000000000e2');
select public.request_swap((select f1 + 51 from test.d), 2::smallint);
select test.as_user('00000000-0000-0000-0000-0000000000e1');
select public.offer_swap((select f1 + 51 from test.d), 2::smallint);
select test.as_user('00000000-0000-0000-0000-0000000000e3');
select test.expect_error('select public.edit_roster(''[]'')', 'invalid_edit');
select test.expect_error('select public.edit_roster(null)', 'invalid_edit');
select test.expect_error('select public.edit_roster(jsonb_build_array(test.change(50, 1, ''משולש א'', ''לא מוכר'')))', 'name_not_on_roster');
select test.expect_error('select public.edit_roster(jsonb_build_array(test.change(50, 1, ''משולש א'', null)))', 'name_not_on_roster');
select test.expect_error('select public.edit_roster(jsonb_build_array(test.change(50, 1, ''משולש א'', ''משולש א'')))', 'invalid_edit');
select test.expect_error('select public.edit_roster(jsonb_build_array(test.change(50, 1, ''משולש א'', ''משולש ב''), test.change(50, 1, ''משולש א'', ''משולש ג'')))', 'invalid_edit');
select test.expect_error(format('select public.edit_roster(jsonb_build_array(jsonb_build_object(''night'', %L, ''slot'', 2, ''from'', ''חסן'', ''to'', ''משולש ג'')))', (select past from test.d)), 'shift_in_past');
-- One stale shift: nothing at all is saved.
select test.expect_error('select public.edit_roster(jsonb_build_array(test.change(50, 1, ''משולש א'', ''משולש ב''), test.change(51, 2, ''מישהו אחר'', ''משולש ג'')))', 'roster_changed');
select test.eq(test.on_shift(50, 1), 'משולש א', 'all or nothing');

select public.edit_roster(jsonb_build_array(
  test.change(52, 1, 'משולש ג', 'משולש א'), test.change(50, 1, 'משולש א', 'משולש ב'),
  test.change(51, 2, 'משולש ב', 'משולש ג'))) as edit_id \gset
select test.eq(test.on_shift(50, 1), 'משולש ב', 'first of three');
select test.eq(test.on_shift(51, 2), 'משולש ג', 'second of three');
select test.eq(test.on_shift(52, 1), 'משולש א', 'third of three');
select test.eq((select swap_requested from public.shifts where night = (select f1 + 51 from test.d) and slot = 2), false, 'open request closed');
select test.expect_error(format('select public._edit_roster(null, ''[]'', %L, false)', :'edit_id'), 'permission denied');
reset role;
select test.eq((select count(*) from public.shifts where planned_assignee like 'משולש%' and assignee <> planned_assignee), 3::bigint, 'the original roster stays');
select test.eq((select count(*) from test.mail where subject = 'המשמרות שלך השתנו' and to_email = 'e1@example.com'
                 and body like '%עכשיו שלך:%כבר לא שלך:%(עברה ל-משולש ב)%'), 1::bigint, 'one notice with both changes');
select test.eq((select count(*) from test.mail where subject = 'המשמרות שלך השתנו'), 2::bigint, 'the editor is not told');
select test.eq((select count(*) from test.mail where to_email = 'e1@example.com' and subject like 'בקשת החילוף בוטלה%'), 1::bigint, 'the volunteer is told');
select test.eq((select count(*) from public.audit_log where action = 'roster_edit' and actor_name = 'משולש ג'), 3::bigint, 'in the history');
set role authenticated;
-- Undo: only by the editor, once, all together.
select test.as_user('00000000-0000-0000-0000-0000000000e1');
select test.expect_error(format('select public.undo_roster_edit(%L)', :'edit_id'), 'edit_not_found');
select test.as_user('00000000-0000-0000-0000-0000000000e3');
select public.undo_roster_edit(:'edit_id');
select test.eq(test.on_shift(50, 1) || test.on_shift(51, 2) || test.on_shift(52, 1), 'משולש אמשולש במשולש ג', 'all put back');
select test.expect_error(format('select public.undo_roster_edit(%L)', :'edit_id'), 'edit_already_undone');
-- An open shift can be filled, and undone back to open; not once someone changed it since.
select public.edit_roster(jsonb_build_array(test.change(52, 2, null, 'משולש א'))) as open_edit \gset
select public.undo_roster_edit(:'open_edit');
select test.eq(test.on_shift(52, 2), null::text, 'open again');
select public.edit_roster(jsonb_build_array(test.change(52, 2, null, 'משולש א'))) as open_edit \gset
select public.edit_roster(jsonb_build_array(test.change(52, 2, 'משולש א', 'משולש ב')));
select test.expect_error(format('select public.undo_roster_edit(%L)', :'open_edit'), 'roster_changed');
reset role;

\echo 'All rule tests passed.'
