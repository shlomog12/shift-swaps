# UX tasks

Backlog from the UX review. Numbers match the review; done tasks are kept for reference.

## Done

1. In-app confirmation dialog instead of the browser's confirm/prompt.
2. Toasts after every action; the shift sheet closes on success.
3. "Awaiting your decision" in "My shifts", with a badge on the tab.
4. "Your next shift" card at the top of the opening screen.
5. Dark mode following the device.
6. Gender-neutral wording.
26. One swap action per shift state; "swap request" vs "swap offer" terminology.
27. WhatsApp offer after an action is a dismissible bar, with "don't offer again".
28. Honest note on who can see the admin's phone.
29. Wording fixes in the WhatsApp features.
30. Share buttons as an outlined secondary style, after the main action.
31. Roster sharing at the top of the calendar, with clear labels.
32. Swap-offer form: "nothing in return" first, next two weeks of shifts first.
33. Incoming offers: buttons under the text.
34. Share offer uses the shared feedback component.
35. One "shift history" section in the shift sheet.
36. Profile sheet (settings, invitation, admin phone, sign-out).
7. Month grid: readable names (0.74rem, one line with ellipsis, full name on hover/aria).
8. Month grid: tapping a name opens that shift directly; tapping the day selects it.
9. Colour legend above the grid; swap requests also carry a ⇄ glyph.
10. Midnight rule explained once ("הבנתי"), then behind "איך לקרוא את היומן?"; the moon is gone.
12. Urgency tags ("הלילה", "מחר בלילה") on upcoming shifts in lists.
13. Swap board and open shifts grouped by week; open shifts beyond three weeks behind "show more".
37. Share my own shifts on WhatsApp from "My shifts" (two weeks / month, no link).
38. "Add to Google Calendar" on each of my upcoming shifts.
11. Optional notes on a swap request, on volunteering and on a direct swap offer: shown in the app,
    in WhatsApp messages, in history and in the owner's e-mail; cleared when the request ends.
14. Installable PWA: PNG icons (192/512/maskable/apple-touch), service worker (pages network-first, assets
    cached), install button in the profile, "no connection" bar.
39. Personal calendar subscription: `calendar_tokens` table and RPCs (create / replace token), the
    `calendar-feed` edge function serving an iCalendar feed, and a profile section with Google / iPhone
    subscribe links, copy, sharing and privacy notes, and "new link". Needs the migration applied and the
    function deployed (README, step 6).

22. Accessibility: SVG icons instead of emoji, 44px touch targets (36px compact), focus kept inside open
    sheets and dialogs and returned on close, aria-current on the active tab.
18. Name picker: names can be picked from the roster only (also enforced in the database); a
    spelling-tolerant search with "did you mean…?"; "my name is not on the list" asks an admin on WhatsApp.
21. History: grouped by day (today / yesterday / weekday and date), filters for all, involving me, swaps,
    assignments and users (admins).
23. Loading placeholders in the shape of the content instead of "טוען...".
20. Admin: a "reports" tab with shifts per person per month (bars, the average marked, "a lot" / "few"
    flags, first/second split), and an alert at the top of the admin screen on open shifts in the coming
    week, with a WhatsApp share.
24. Swipe between months in the calendar (RTL: drag right for the next month), with a short slide.
19. Admin: inner tabs (users with the pending badge, building nights, import); users as a list with a "⋯"
    action sheet, destructive actions set apart; search when there are many users.

Requested after the review:

40. Admin/user mode switch says what it does ("מעבר למצב משתמש" / "מעבר למצב מנהל"), a toast confirms the
    mode, and admin mode shows a yellow line under the top bar.
41. Month arrows are SVG chevrons pointing outwards (the ‹ › characters were mirrored by RTL).
42. Optional Hebrew dates (calendar toolbar or profile): Hebrew day in each cell, Hebrew months under the
    month title, the full Hebrew date in day details, lists and the shift sheet. Holidays, fasts and
    memorial days are always marked (dot in the grid, tag with the name), with Israeli rules for moved days.
43. Eves of days of rest (hollow ring in the grid, "ערב פסח" tag) and Shabbat (tinted Saturday cells,
    "שבת" tag); the legend explains both. Fridays have no "ערב שבת" tag: their shifts are before dawn,
    and the tag read as the night between Friday and Saturday.
44. The all / mine / open / swaps filters appear only in list view; the month grid always shows everything.
45. Sharing the roster and "my shifts" opens a dialog with the choices (instead of expanding in place), and
    the roster share button has room below it.
46. Link previews: Open Graph tags and a 1200×630 PNG preview image, so a shared link shows a title,
    description and image in WhatsApp and similar apps.
47. No promise of e-mails in messages; when the shift owner has not joined, the sheet, dialogs and WhatsApp
    text say only an admin can approve for now and how to join.
48. Admins set a user's roster name by picking it from the roster (taken names locked, the current one
    marked, spelling-tolerant search); a new name not on the roster sits behind its own option.
49. System admin: an admin without a roster name ("אחראי מערכת"), approved in one step; full admin rights,
    no taking or swapping shifts, no "mine" tab.
50. Original roster: kept next to the current one, rebuilt from the history with a preview, optional
    admin edits are one-off unless "replace in the original too" is ticked, a typed confirmation before the
    reconstruction replaces the original, an original view in the calendar and the fairness report.
51. Next roster from the original: same order, same weekday option, first/second swap, replace or leave
    (shifts become open); nothing assigned automatically: an editable preview where the admin fills a
    leaver's marked shifts and sets a newcomer's; then saved like an import.
52. CSV export of any date range (current or original), Excel-friendly and re-importable.
53. Paid swaps: an amount (default ₪250, up to ₪500) on a swap request or a direct offer with nothing in
    return; whoever hands over the shift pays whoever takes it; a "payments" card in "mine" with how to pay
    (copies the payee's phone, to paste in PayBox) and "paid" / "received"; admins see open payments
    and can cancel one.
54. Phone notifications (Web Push, no e-mail): every existing notice also goes to subscribed devices, plus an
    evening reminder before a shift (pg_cron); profile section to turn on/off, test, and reminders on/off.
55. A phone number for every user ("מספר הטלפון שלי" in the profile, suggested once after picking a name):
    WhatsApp messages to a specific person open their chat directly; payments use the same number for
    PayBox. Approved members see each other's numbers.
56. "Act as a user": one name per line.
15. (Done as part of 54: reminders by phone notification instead of e-mail.)
52. Act as a user: any admin picks a roster name, sees the app as that user and can act for them; the
    server runs the action as that user and the history shows "<admin> בשם <user>". The calendar legend and
    list filters drop "mine" for a system admin, who otherwise has the same rights as any admin.
53. History privacy: users see only entries about them (they did it, it was done for them, or their name is
    in it); only admins see the whole history. Enforced by the database, not just hidden in the app.

Second review (after the paid swaps, notifications, phones and act-as work):

57. Acting as a user: the profile says whose it is; the calendar link and phone notifications (which belong to
    the admin's own account and device) are hidden, so "new link" can no longer break that user's calendar;
    the phone section is titled "<name>'s phone" and warns that saving changes their number.
58. Acting as a user: when the app opens still acting for someone (kept on the server for up to 12 hours), a
    dialog asks whether to go on or leave; the bar says it ends after 12 hours; a toast on leaving.
59. Payments in three stages: waiting to be paid → marked paid, waiting for the payee → received. The payee
    gets "received" / "not received" (back to waiting, the payer is notified); a payment marked paid and not
    answered for 7 days closes by itself. The badge counts only payments waiting for me.
60. Amount field: quick picks (₪100/200/250/300), ₪10–₪500 in whole shekels, an error and a disabled button
    when it is empty or out of range (it used to send ₪250 silently).
61. Gender-neutral wording in the act-as picker, the view-only error, act-as toasts and the bar, and the
    payment notices (no "סימן/ה").
62. Names checked against the roster: the admin edit in the shift sheet and the next-roster inputs (replace,
    join, every table cell) mark a name that is not on the roster, offer "אולי <close name>?", and ask before
    creating a new name; spacing/case variants are saved in the roster's spelling.
63. One term: "הלוח המקורי" in text, "בפועל / מקורי" on the switches (no more "הרשימה המקורית", "לפי המקור").
64. Next roster: the setup and the edited table are kept in this browser until created or deleted ("התחלה
    מחדש" / "מחיקת הטיוטה"); filter all / needing attention (empty, not on the roster, same person twice) /
    new and changed; "next cell needing attention"; the average per person, and each joiner's count beside it.
66. Top bar: only the inbox bell and the profile button (with a "מנהל" pill in admin mode). The admin/user
    switch and "פעולה בשם משתמש…" moved to a "ניהול" section in the profile.
70. After volunteering, a swap offer or a swap request, a one-time dialog offers phone notifications ("not
    now" waits 30 days); not while acting for someone, nor when they are on, blocked or unsupported.
71. In-app inbox: a bell with the unread count; every notice the app sends is kept 60 days, read or not,
    with or without phone notifications; entries about a shift open it. Reading while acting for someone
    does not mark their entries read.
72. Payments open over 3 days count in the admin tab badge and the "דוחות" inner tab, flagged in the list;
    admins can mark a payment paid or received for the two sides, besides cancelling it.
73. Undo in the toast (10 seconds): admin assignment or clearing in the shift sheet (also puts back the original
    roster when that changed too), starting or leaving "act as", and adding/removing an admin (not yourself).
    Swap requests cancelled by an assignment are not brought back.
65. "בניית לוח": next roster first, then nights; "restore the original roster from history" folded under
    "מתקדם".
83. Reset the swaps: under "מתקדם" in board building, puts the actual roster back to the original for a range
    (default from today; shifts that started are left alone), with a preview, a typed "איפוס", and a backup CSV
    of the actual roster downloaded first (re-import it to undo).
84. Anyone's shifts: "המשמרות של…" in the calendar toolbar (searchable names) and "כל המשמרות של X" in a
    shift sheet open that person's upcoming shifts by week, with a WhatsApp button.
85. Paid swap quick amounts: ₪150 / 250 / 300 / 350 (default ₪250).
86. Act as a user also for a roster name with no account: actions run under the admin's account with that
    name and without admin rights (take, swap request, volunteer, offer, approve on their shifts); the history
    shows "<admin> בשם <name>". Phone and notifications stay hidden then; the bar says the person is not in the
    app yet. Once someone claims the name, acting for it uses their account. Their pending offers made this
    way stay under the admin's account (an admin can withdraw them).
87. "המשמרות של…" is one sheet: search and tap names to add or remove several people, their upcoming shifts
    right below as the choice changes, the choice kept for next time; a shift opened from it comes back to it.
88. Sharing the roster moved to the top bar (WhatsApp icon beside the bell, on every screen): the coming week,
    this month or next month.
89. Fix: accepting a volunteer offer an admin made for a name without an account gave the shift to the admin
    (the name was read from the account); a direct swap offer made that way was refused as changed. The name
    now comes from the offer itself.
90. Shift sheet: volunteers and offers waiting for the owner (or an admin) come first, in a highlighted box,
    right under the name; "cancel the swap request" moved to the end as a red link.
91. Third review, by screen:
    - Notifications open the shift they are about (read from their text, so older ones too); the inbox
      no longer mentions payments.
    - "My shifts": the coming month, then "show more"; no name on each row; "⇄ open swap request" as a tag.
    - Swaps board: "yours" instead of your own name; "0 volunteers" / "volunteered · waiting" in short.
    - History: filters on one sideways-scrolling row; no e-mail on each entry (on hover for admins).
    - Pending users: approve and system admin stay; block and delete moved into a "⋯" menu.
    - Reports: the title above, the month alone between the arrows.
    - Next roster: "(92 nights)" no longer breaks across lines.
    - Calendar: "how to read the calendar?" and the actual/original choice in one "⋯" menu for everyone.
    - "Waiting for your decision": with one volunteer, "approve <name>" right in the card.
92. Open shifts stop at the last night with someone on it: empty nights after it (created ahead) are not built yet
    and no longer show as open (swaps board, next-shift card, the admin's open-this-week alert). The board says
    "the roster is built up to <date>".
93. Open shifts are for admins only: the board's "open shifts" section, the "there are X open shifts" hint and
    the list filter "פנויות" are hidden from regular users (and in user mode). The calendar still shows an empty
    shift as "פנוי", and anyone can still take it from its sheet.
94. Instant sync to Google Calendar (the luach-il way): "חיבור ליומן גוגל" in the profile gets a short-lived
    Calendar token in the browser (Google Identity Services; nothing stored on the server) and writes my
    upcoming shifts into my primary calendar, marked so only the app's own events are touched. It syncs when the
    app opens (silent sign-in) and whenever my shifts change; "stop" can also remove them. The subscription
    (feed) stays for iPhone and other calendars, with a note that Google refreshes it only every few hours.
    One way only: the calendar is for viewing. Nothing edited there changes a shift; at the next sync the app
    puts back any event that was edited (text or time) or deleted, and each event says so.
95. Google Calendar sync from the server, so the calendar follows shifts also while the app is closed: the user
    connects once (Google code popup); the `gcal` edge function keeps a refresh token in `gcal_links` (service
    role only) and syncs within seconds of any change to that person's shifts (a trigger on shifts queues one
    sync per person in `gcal_outbox`, a pg_net trigger calls the function). "Sync now" and "disconnect" (revokes
    at Google, optionally removes the events). Until set up, the browser sync of task 94 is used. Shifts in
    progress stay in the calendar; only events that have not ended are touched.
96. Google Calendar: the narrower `calendar.app.created` permission instead of `calendar.events`. Both syncs write
    to a separate "שמירות" calendar the app creates in the user's account (made again if deleted) and can reach
    nothing else there, so even a leak of the server's tokens and secret would expose only shift calendars.
    "Stop / disconnect and remove" deletes that calendar.
97. Calendar events deleted or edited by hand come back without waiting for a shift change: the app asks the server
    to sync when it opens (at most every 15 minutes), and a daily job (03:00 UTC, pg_cron) queues a sync for
    everyone connected. Finished queue rows older than a week are cleared.
98. Welcome checklist, once per user (also existing ones, once): right after choosing a name, "what to set up"
    with a button and a ✓ for each: phone, phone notifications, Google Calendar ("שמירות"), install on the home
    screen (with the iPhone steps). Skippable, reopened from the profile; it replaces the phone suggestion card.
99. Admin notice choices (profile → ניהול): "a new user is waiting for approval", off by default. When on, every
    sign-up sends that admin a phone notification and a bell entry; tapping it opens the admin tab (?tab=admin).
    The sign-up e-mail to admins is unchanged. More admin notice types can be added to the same section.
100. Fix: a calendar sync request never picked up (queued before the trigger existed) blocked all later ones
    for that person. Only a request from the last 2 minutes now counts as waiting; unstarted ones older than
    10 minutes are closed (once now, and by the daily job).
    Cause found: the calendar trigger had a mistyped project address ("Could not resolve hostname"); the trigger
    file now takes the address from the working push trigger, so nothing is typed by hand.
101. Profile as one line per part, each with its status ("מחובר ✓", "חסומות בדפדפן" in amber, the phone number,
    "מצב מנהל"…); tapping a line opens its details, one at a time. The calendar subscription moved under
    "advanced" inside "יומן גוגל"; sign out and privacy are a small line at the bottom.
102. Privacy policy brought up to date: phone numbers and who sees them, phone notifications and the inbox,
    the calendar link, Google Calendar (only the app's own "שמירות" calendar, the stored permission, how to
    disconnect) with Google's Limited Use statement (needed for Google's verification), acting on behalf, history
    privacy, WhatsApp. No e-mails are sent (the queue was never delivered), so Brevo and the e-mail part are gone.
103. Notices no longer go into the e-mail queue (it was never delivered and only kept names and addresses);
    the queued ones are deleted. Every notice still reaches the inbox and, when on, the phone. The README's
    setup now has phone notifications and Google Calendar sections; "share my shifts" got room below it.
104. Google: `calendar.app.created` is a non-sensitive scope, so no app verification and no 100-user cap.
    The site is verified in Search Console (file `public/google528c1a9b7a81dd06.html`, keep it); what is left
    is the branding verification (Branding page → verify) so the app's name shows on Google's consent screen.
105. Branding verification is not possible as things are: the Supabase sign-in domain (…supabase.co) is an
    authorized domain that cannot be verified as ours (only a Supabase custom domain would change that). So the
    sign-in screen now says Google's window will show "to continue to <…supabase.co>" and that this is the app's
    server. Its description no longer mentions taking open shifts.
106. "שלי" lighter: the upcoming shifts first; below them only what still waits for an answer (pending
    volunteerings and swap offers, with "ביטול ההצעה"). Decided ones (approved, declined, cancelled) are
    folded into "התנדבויות והצעות קודמות (N)".
107. Inbox shows what is new and the last two days (at least the latest three); older notices behind
    "הצגת N הודעות קודמות". Shorter header line.
108. More room around the buttons in the profile's admin item.
109. Inbox rows as two short lines instead of cards: what happened ("החילוף אושר – המשמרת שלך"), then the shift
    and how long ago ("1.12 · שלישי · 00:00–03:00 · לפני 21 דק׳"); a dot marks new ones. The full text only for
    notices without a shift. At first the latest five (all unread ones, if more); the rest behind a link.
68. Shift sheet, admin edit: "בלוח המקורי: X" when the current assignee differs, with "החזרה למקורי".
69. The reminder time (20:00 in winter, 21:00 in summer, from the 18:00 UTC job) in the profile and the
    notifications offer; a toast when reminders are turned on or off.
74. Reports: a swaps balance (handed over / taken / open shifts taken) and a payments balance (paid /
    received / still owed / still due) per person for the month.
67. Calendar toolbar: the Hebrew-dates switch lives only in the profile; "actual / original" moved to a "⋯"
    menu (admins), and the original-roster banner has "חזרה לשיבוץ בפועל".
75. Export: quick ranges (this month, next month, today to the end of the roster) and one line on "actual"
    vs "original".
77. Next roster defaults: it starts on the first night from today with nobody on it (one open shift in a built
    night does not count) and runs three months, built from the same number of days right before it;
    "back to the default" once the dates were changed.
78. The "keep the same weekday" option is gone: the next roster carries the order straight on from where the
    previous one ends, whatever the weekday (variety is welcome).
79. Bug reports and feature requests: two buttons in the profile open a WhatsApp chat with the admin marked
    as technical support (Admin → users → an admin → "הגדרה כתומך טכני", at most one), on the phone from
    their profile, so the number is seen only by approved members and is not built into the app. A short
    template, the reporter's name and the device. Hidden while no contact (or no phone) is set; admins see
    how to set it up.
81. Date fields show the date with the month's name ("יום שני, 4 בינואר 2027"); the device's own format made
    4 January read as 1 April. More room below them.
82. Next roster asks only about the new roster: start date and how long (one, two or three months). The
    source is the same number of nights right before it, said in one line; another source only under
    "מתקדם".
80. Paid swaps cut back to the essentials: the amount on a swap request or a direct offer stays; right after
    approving, the payer sees "agreed: ₪X to Y" with the payee's phone to paste in PayBox. No payment records,
    no paid / received tracking, payments card, admin list, badge or balance (replaces most of 53, 59, 60's
    tracking parts, 72 and the payments half of 74). Only when an admin approves for the owner is the owner
    told what was agreed.

## Setup still to do (owner)

Done in code, waiting for steps in Supabase. Order matters: database first, then the function.

- [x] **Check which migrations are applied** (SQL Editor → New query → Run). It only checks, it changes nothing:
  ```sql
  select
    to_regclass('public.swap_requests')   is not null as swap_requests,
    exists (select 1 from information_schema.columns
            where table_name = 'profiles' and column_name = 'phone') as admin_phone,
    to_regclass('public.calendar_tokens') is not null as calendar;
  ```
  For every `false`, run its file below, in this order.
- [x] (already applied) `false` in swap_requests → run all of `supabase/migrations/20261201000000_swap_requests.sql`.
- [x] (already applied) `false` in admin_phone → run all of `supabase/migrations/20261202000000_admin_phones.sql`.
- [x] (applied) `false` in calendar → run all of `supabase/migrations/20261203000000_calendar_feed.sql`
      (task 39). Expected result: "Success. No rows returned".
- [x] (deployed from the Supabase dashboard) **Deploy the calendar function** (terminal, from the project folder, after the SQL above):
  ```sh
  git pull
  supabase functions deploy calendar-feed --no-verify-jwt
  ```
  First time on this computer: install the Supabase CLI, `supabase login`,
  `supabase link --project-ref <project-ref>` (README, step 5).
- [x] **Check the function**: open `https://<project-ref>.supabase.co/functions/v1/calendar-feed?token=test`.
      "not found" is correct; a 401 / JWT error means it was deployed without `--no-verify-jwt`.
- [x] (feed verified; Google refreshes subscribed calendars on its own schedule) **Check in the app**: profile → "חיבור המשמרות ליומן" → "הוספה ליומן גוגל", and confirm the shifts
      appear on the right dates and times.

- [x] (applied) **Swap notes (task 11)**: SQL Editor → run all of `supabase/migrations/20261204000000_swap_notes.sql`.
      Until then the app works as before, and notes are simply not saved.

- [x] (applied) **Roster-only names (task 18)**: SQL Editor → run all of
      `supabase/migrations/20261205000000_claim_roster_name_only.sql`. Until then the app already hides
      the free-text name, but the database would still accept one.

- [x] (applied) **Original roster (stage 1)**: SQL Editor → run all of `supabase/migrations/20261206000000_planned_roster.sql`.
      Then in the app: ניהול → בניית לוח → "שחזור מההיסטוריה", check the preview, save.

- [x] (applied) **Act as a user (task 52)**: SQL Editor → run all of `supabase/migrations/20261207000000_act_as.sql`.
      Until then "בשם…" shows an error and the history has no "בשם" lines.

- [x] (applied) **History privacy (task 53)**: SQL Editor → run all of `supabase/migrations/20261208000000_history_privacy.sql`
      (after the act-as one: it uses the new `by_id` column). Until then the app already shows users only
      their own entries, but the database would still hand out the full history.

- [x] (applied) **Paid swaps**: SQL Editor → run all of `supabase/migrations/20261209000000_paid_swaps.sql`.

- [x] (done, test notification arrived) **Phone notifications**: (1) SQL Editor → run all of `supabase/migrations/20261210000000_push_notifications.sql`.
      (2) Edge Functions → Deploy a new function → Via Editor → name `push-send` → paste
      `supabase/dashboard/push-send.ts` → Deploy → turn off "Enforce JWT verification".
      (3) SQL Editor → run `supabase/dashboard/push-outbox-trigger.sql` with PROJECT_REF replaced
      (or a Database Webhook on push_outbox Insert → push-send).
      (4) App → profile → "התראות לטלפון" → turn on → "שליחת התראת בדיקה".

- [x] (applied) **Phones for everyone**: SQL Editor → run all of `supabase/migrations/20261211000000_member_phones.sql`.
      Until then only admins can save a phone, and WhatsApp messages open the chat picker as before.

- [x] (applied) **Payment confirmation (task 59)**: SQL Editor → run all of
      `supabase/migrations/20261212000000_payment_confirmation.sql`. Until then "לא קיבלתי" shows an error,
      and the admin's open payments list drops a payment as soon as it is marked paid.

- [x] (applied) **Simpler paid swaps (task 80)**: SQL Editor → run all of
      `supabase/migrations/20261214000000_simple_paid_swaps.sql`. Until then approving a paid swap still
      records a payment and sends "pay" / "received" notices, which the app no longer shows.
- [x] (applied, queue empty) **No e-mails (task 103)**: SQL Editor → run all of `supabase/migrations/20261223000000_no_emails.sql`.
- [x] (applied; trigger address fixed by hand, a sync now takes ~2 seconds) **Calendar queue fix (task 100)**: SQL Editor → run all of `supabase/migrations/20261222000000_gcal_queue_fix.sql`.
- [x] (applied) **Admin notices (task 99)**: SQL Editor → run all of `supabase/migrations/20261221000000_admin_notify.sql`.
      Then profile → ניהול → tick "התראה כשמשתמש חדש מחכה לאישור".
- [x] (applied) **Daily calendar sync (task 97)**: SQL Editor → run all of `supabase/migrations/20261220000000_gcal_daily.sql`.
      The sync on opening the app needs nothing.
- [x] (done, works: the "שמירות" calendar shows the shifts) **Google Calendar sync from the server (task 95)**, after task 94's Google setup:
      (0) Google Cloud → Data Access: tick `.../auth/calendar.app.created` and untick `.../auth/calendar.events`.
      (1) SQL Editor → run all of `supabase/migrations/20261218000000_gcal_server_sync.sql`, then all of
          `supabase/migrations/20261219000000_gcal_own_calendar.sql`.
      (2) Google Cloud → Credentials → "Shift Swaps" → copy the **Client secret**; Supabase → Edge Functions →
          Secrets → add `GOOGLE_CLIENT_SECRET` with it (never paste it anywhere else).
      (3) Edge Functions → Deploy a new function → Via Editor → name `gcal` → paste `supabase/dashboard/gcal.ts`
          → Deploy → turn off "Enforce JWT verification" (the function checks the login itself).
      (4) SQL Editor → run `supabase/dashboard/gcal-outbox-trigger.sql` with PROJECT_REF replaced.
      (5) App → profile → "סנכרון ליומן גוגל" → connect.
- [x] (done) **Google Calendar sync (task 94)**, in the app's own Google Cloud project (OAuth client "Shift Swaps",
      `268365983604-…`, now in the code): (1) the client's Authorized JavaScript origins include
      `https://shlomog12.github.io`; (2) APIs & Services → Library → Google Calendar API → Enable; (3) OAuth
      consent screen / Google Auth Platform → Data Access → add the `.../auth/calendar.events` scope. Until the
      app is verified for that scope, users see "Google hasn't verified this app" (Advanced → continue).
- [x] (applied) **Accepting for names without an account (task 89)**: SQL Editor → run all of
      `supabase/migrations/20261217000000_accept_for_unregistered.sql`.
- [x] (applied) **Act for names without an account (task 86)**: SQL Editor → run all of
      `supabase/migrations/20261216000000_act_as_unregistered.sql`. Until then such a name is view only, as before.
- [x] (applied, works in the app) **Technical support (task 79)**: SQL Editor → run all of `supabase/migrations/20261215000000_tech_support.sql`.
      Then in the app: ניהול → משתמשים → your account → "הגדרה כתומך טכני", and make sure your profile has
      a phone ("מספר הטלפון שלי"). A `VITE_FEEDBACK_PHONE` GitHub variable is no longer used and can be deleted.
- [x] (applied) **Inbox (task 71)**: SQL Editor → run all of `supabase/migrations/20261213000000_inbox.sql`.
      Until then the bell is hidden; nothing else changes.

## Next, in recommended order

Nothing left before the last group.


## Closed without building

76. Showing the phone suggestion only in "mine" or after a first action. Kept everywhere on purpose: a phone
    added early lets others message the person directly, before they ever need it.

17. Mutual swap between two shifts. Covered by swap offers: offering one of my shifts in return is a
    mutual swap, and the owner accepts or declines it in one step.

## Last (decide at the end)

25. Profile: notification preferences. Partly done in 54 (evening reminders on/off); per-type choices only if asked.
