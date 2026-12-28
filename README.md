# Shift Swaps

Mobile-first web app (Hebrew, RTL) for the night-guard roster: a calendar of all shifts (two per night,
00:00–03:00 and 03:00–06:00), taking open shifts, asking for a swap, a swap board, approving hand-overs,
a full history of who did what, and admin tools for building the roster. See [PLAN.md](PLAN.md).

- **Frontend:** React + TypeScript (Vite), static site on GitHub Pages.
- **Backend:** Supabase – Postgres, Google sign-in, Realtime, edge functions for phone notifications
  (`push-send`), Google Calendar sync (`gcal`) and the calendar feed (`calendar-feed`).
- All rules live in the database (`supabase/migrations`): the browser can only read tables, every change
  goes through a Postgres function that checks permissions and writes the audit log.

## Project layout

| Path | Contents |
|---|---|
| `src/components` | Screens: calendar, shift actions, swap board, my shifts, history, admin |
| `src/lib` | Supabase client, RPC wrappers, data loading, dates, Google Sheets import parser |
| `supabase/migrations` | Database schema, permissions and business rules |
| `supabase/tests` | Rule tests that run the schema on a plain Postgres |
| `supabase/functions/send-emails` | Optional, not set up in production: sends queued e-mails through Brevo |
| `supabase/functions/calendar-feed` | Edge function that serves a user's shifts as an iCalendar feed |
| `.github/workflows/ci.yml` | Tests on every push; deploys `main` to GitHub Pages |

## Setup

### 1. Supabase project

1. Create a free project at [supabase.com](https://supabase.com) (region: Frankfurt is closest to Israel).
2. **SQL Editor** → for each file in `supabase/migrations`, oldest first: paste its contents → **Run**.
3. **Project Settings → API**: note the *Project URL* and the *anon public* key.

### 2. Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com) create a project.
2. **APIs & Services → OAuth consent screen**: user type *External*, fill in the app name and your e-mail,
   keep the default scopes (email, profile). Then **Publish app** (while the app is in *Testing* only listed
   test users can sign in). No review is needed: the Google Calendar sync (step 6) adds only the
   `calendar.app.created` scope, which Google lists as non-sensitive. To show the app's name on the consent
   screen, verify the branding (Branding page: home page, `/privacy.html` as the privacy policy, the domain
   verified in Search Console; the verification file is `public/google528c1a9b7a81dd06.html`, keep it).
3. **Credentials → Create credentials → OAuth client ID** → *Web application*.
   Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`.
4. In Supabase: **Authentication → Sign In / Providers → Google** → enable, paste the client ID and secret.
5. **Authentication → URL Configuration**:
   - Site URL: `https://<github-user>.github.io/shift-swaps/`
   - Redirect URLs: the same URL, plus `http://localhost:5173/` for local development.

### 3. Deployment (GitHub Pages)

1. Repository **Settings → Pages → Source: GitHub Actions**.
2. **Settings → Secrets and variables → Actions → Variables**: add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` (the anon key is public by design; access is enforced by the database).
3. Push to `main`. The workflow runs the tests and publishes the site.

### 4. First admin

Sign in to the app once, pick your name, then run in the Supabase SQL Editor:

```sql
update public.profiles set is_admin = true where email = 'your-address@gmail.com';
```

From then on, admins can promote others from the **ניהול** tab. Admins can switch between the admin view
and the regular user's view with the button in the top bar.

Users pick their roster name once, on first sign-in; after that only an admin can change it.

An admin does not need a roster name: a system manager who runs the roster but is not one of the guards
(for example a rotating duty officer's account). Approve a new sign-up with **כאחראי מערכת** in the
**ניהול** tab, or make an approved user without a name an admin. They have exactly the same rights as any
other admin; the only difference is that no roster name is theirs, so they appear as "אחראי מערכת".
Removing them from the admins sends them to the name picker.

Any admin can act as another user with **בשם…** in the top bar: pick a roster name and the app shows what
that user sees, and every action (taking a shift, a swap request, approving an offer) runs on the server as
that user, with that user's permissions. The history shows "<admin> בשם <user>". The choice is kept on the
server (table `acting_as`) until the admin leaves it, and expires after 12 hours. A roster name nobody has
claimed yet can only be viewed.

**Editing the roster:** besides asking for a swap and choosing among the offers, any user can record a swap
that was already agreed, also between other people (for example a three-way swap): **עריכת הסידור** in the
calendar, tap each shift and choose who will do it, then save everything at once. Nobody has to approve. If one
of the shifts changed meanwhile nothing is saved; everyone involved gets a notice, the editor is offered a
WhatsApp message to each and an undo, and the history records it. Needs `20261230000000_roster_edit.sql`.

The history is private: a user sees only the entries about them (they did it, an admin did it for them, or
their roster name is in it). Only admins see all of it. The database enforces this.

### 5. Phone notifications

1. SQL Editor → run `supabase/migrations/20261210000000_push_notifications.sql` (and the later migrations).
2. Edge Functions → Deploy a new function → Via Editor → name `push-send` → paste
   `supabase/dashboard/push-send.ts` → Deploy → turn off "Enforce JWT verification".
3. SQL Editor → run `supabase/dashboard/push-outbox-trigger.sql` with `PROJECT_REF` replaced by the project's
   id (a pg_net trigger that calls the function for every new `push_outbox` row).
4. In the app: profile → "התראות לטלפון" → turn on, then "שליחת התראת בדיקה".

The app sends no e-mails: every notice goes to the in-app inbox and, when turned on, to the phone.
Notices no longer go into `email_outbox` (migration `20261223000000_no_emails.sql`). Sending e-mails again
(Brevo, `send-emails`) would need those notices restored and the privacy policy updated.

### 6. Google Calendar sync

Each user can connect a separate "שמירות" calendar that the server keeps up to date (`calendar.app.created`:
the app reaches only calendars it created).

1. Google Cloud: the OAuth client's Authorized JavaScript origins include the app's origin; APIs & Services →
   Library → Google Calendar API → Enable; Data Access → add `.../auth/calendar.app.created`.
2. SQL Editor → run `20261218000000_gcal_server_sync.sql`, `20261219000000_gcal_own_calendar.sql`,
   `20261220000000_gcal_daily.sql` and `20261222000000_gcal_queue_fix.sql`.
3. Edge Functions → Secrets → `GOOGLE_CLIENT_SECRET` (the OAuth client's secret).
4. Deploy `gcal` from `supabase/dashboard/gcal.ts` (turn off "Enforce JWT verification").
5. SQL Editor → run `supabase/dashboard/gcal-outbox-trigger.sql` (after the push trigger; it reuses its address).
6. In the app: profile → "יומן גוגל" → "חיבור ליומן גוגל".

### 8. Assistants (MCP, read-only)

`supabase/functions/mcp` lets Claude, ChatGPT or Gemini answer questions about the roster for a signed-in
user ("when is my next shift?", "who wants a swap this week?"). It only reads, with the user's own token.

1. Authentication → OAuth Server → enable; Authorization Path `/oauth/consent` (with the Site URL
   `https://shlomog12.github.io/shift-swaps` it opens the app's consent screen); allow dynamic client
   registration.
2. Deploy `mcp` (files `index.ts`, `protocol.ts`, `tools.ts`; turn off "Enforce JWT verification").
   SQL Editor → run `20261225000000_oauth_read_only.sql`: tokens issued to assistants (they carry a
   `client_id`) may only read, whatever they call. Redeploy `gcal` too: it refuses them as well.
3. In the assistant, add a custom connector with the address
   `https://<project-ref>.supabase.co/functions/v1/mcp` and sign in with the app's account.

### 9. WhatsApp reminder to the night's guards (admins)

Apply `supabase/migrations/20261226000000_guard_reminders.sql`. It schedules `queue_guard_reminders()` with
pg_cron every 5 minutes. Each admin turns the reminder on under Profile → הגדרות מנהל, with their own time and message.
At that time they get a notice (a phone notification if enabled, and always in the in-app inbox) that opens a
screen with the night's two guards and the message for each, ready to edit; a button opens a WhatsApp chat with
the guard. Nothing is sent without the admin.

### Exporting the roster

**ניהול → ייבוא/ייצוא → ייצוא ל־CSV** downloads any date range as a CSV file (date, night, first shift,
second shift), current or original. It opens in Excel and Google Sheets with Hebrew intact, and the import
accepts the same file back.

### 7. Moving the roster over

In the **ניהול** tab, copy the table from Google Sheets (date, day, first shift, second shift), paste it,
check the preview and import. Each person then signs in and picks their name from the roster names.

## Development

```sh
cp .env.example .env.local   # fill in the Supabase URL and anon key
npm install
npm run dev                  # http://localhost:5173
npm test                     # unit tests
supabase/tests/run.sh        # database rule tests; needs PGHOST/PGPORT/PGUSER of a throwaway Postgres
```

Schema changes go in a new file under `supabase/migrations` and are applied in the SQL Editor
(or with `supabase db push`).
