-- Google Calendar sync writes to a separate "שמירות" calendar the app creates for each user (the
-- calendar.app.created permission: the app reaches only calendars it made, nothing else in the account).
-- Its id is kept here. Run after 20261218000000_gcal_server_sync.sql.

alter table public.gcal_links add column calendar_id text;
