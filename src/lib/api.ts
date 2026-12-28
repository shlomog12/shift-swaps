import { supabase } from './supabase';
import type { AdminContact, AppNotification, AdminUser, RosterName, Slot, UserStatus } from './types';
import type { ImportRow } from './importSheet';
import type { RosterChange } from './rosterEdit';

const ERROR_MESSAGES: Record<string, string> = {
  not_signed_in: 'צריך להתחבר מחדש.',
  choose_name_first: 'קודם צריך לבחור את השם שלך ברשימה.',
  invalid_name: 'השם צריך להיות באורך 2 עד 60 תווים.',
  name_already_chosen: 'כבר נבחר שם. כדי לשנות אותו צריך לפנות למנהל.',
  name_not_on_roster: 'אפשר לבחור רק שם שמופיע ברשימה. אם השם שלך לא שם, צריך לפנות למנהל.',
  name_taken: 'השם הזה כבר שייך למשתמש אחר. אם זה השם שלך, אפשר לפנות למנהל.',
  shift_not_found: 'המשמרת לא קיימת.',
  shift_taken: 'מישהו אחר כבר לקח את המשמרת הזאת.',
  shift_in_past: 'המשמרת כבר התחילה או עברה.',
  shift_empty: 'המשמרת פנויה, אין ממי לבקש חילוף.',
  not_your_shift: 'זו לא המשמרת שלך.',
  no_swap_request: 'אין בקשת חילוף פעילה למשמרת הזאת.',
  already_assignee: 'המשמרת כבר שלך.',
  offer_not_found: 'ההתנדבות לא נמצאה.',
  offer_not_pending: 'ההתנדבות כבר טופלה.',
  request_exists: 'כבר שלחת הצעת החלפה על המשמרת הזאת. אפשר לבטל אותה ולשלוח חדשה.',
  request_not_found: 'הצעת ההחלפה לא נמצאה.',
  request_not_pending: 'הצעת ההחלפה כבר טופלה.',
  stale_request: 'אחת המשמרות השתנתה מאז שנשלחה ההצעה, ולכן אי אפשר לאשר אותה.',
  invalid_price: 'הסכום צריך להיות בין ₪1 ל־₪500.',
  price_with_exchange: 'אפשר לבקש תשלום רק בלי משמרת בתמורה.',
  invalid_link: 'הקישור צריך להתחיל ב־https://',
  no_push_device: 'למכשיר הזה עוד לא הופעלו התראות.',
  invalid_subscription: 'הרישום להתראות נכשל. כדאי לנסות שוב.',
  note_too_long: 'ההערה ארוכה מדי (עד 300 תווים).',
  stale_offer: 'המשמרת השתנתה מאז ההתנדבות, ולכן אי אפשר לאשר אותה.',
  admin_only: 'הפעולה הזאת זמינה רק למנהלים.',
  invalid_time: 'השעה לא תקינה.',
  template_too_long: 'ההודעה ארוכה מדי (עד 1000 תווים).',
  name_has_account: 'לשם הזה כבר יש חשבון באפליקציה.',
  support_must_be_admin: 'רק מנהל יכול להיות התומך הטכני.',
  not_approved: 'החשבון שלך עדיין לא אושר על ידי מנהל.',
  cannot_change_self: 'אי אפשר לשנות את הסטטוס של עצמך.',
  admin_must_stay_approved: 'קודם צריך להסיר את המשתמש מהמנהלים.',
  cannot_delete_admin: 'קודם צריך להסיר את המשתמש מהמנהלים.',
  invalid_import: 'אין שורות לייבוא.',
  import_too_large: 'אפשר לייבא עד 1000 לילות בפעם אחת.',
  invalid_range: 'טווח התאריכים לא תקין (עד 400 ימים).',
  invalid_phone: 'מספר הטלפון לא תקין. אפשר לכתוב למשל 050-1234567.',
  user_not_found: 'המשתמש לא נמצא.',
  both_registered:
    'לשני השמות יש חשבון באפליקציה, ואי אפשר לאחד שני חשבונות. אפשר לנתק אחד מהם מהשם במשתמשים ומנהלים, ואז לאחד.',
  'Could not find the function public.admin_act_as': 'צריך קודם להריץ את המיגרציה של הכניסה בשם משתמש (act_as).',
  'Could not find the function public.admin_rename_name':
    'צריך קודם להריץ את המיגרציה של שינוי שמות (20261224000000_rename_name.sql) ב־SQL Editor של Supabase.',
  roster_changed: 'מישהו שינה בינתיים אחת מהמשמרות, ולכן כלום לא נשמר.',
  invalid_edit: 'השינויים לא תקינים. כדאי לרענן ולנסות שוב.',
  edit_not_found: 'השינוי לא נמצא.',
  edit_already_undone: 'השינוי כבר בוטל.',
  'Could not find the function public.edit_roster':
    'צריך קודם להריץ את המיגרציה של עריכת הסידור (20261230000000_roster_edit.sql) ב־SQL Editor של Supabase.',
  last_admin: 'אי אפשר להסיר את המנהל האחרון.',
};

export function translateError(message: string): string {
  const code = Object.keys(ERROR_MESSAGES).find((key) => message.startsWith(key));
  return code ? ERROR_MESSAGES[code] : `שגיאה: ${message}`;
}

async function call<T = void>(fn: string, args?: Record<string, unknown>): Promise<T> {
  let { data, error } = await supabase.rpc(fn, args);
  // Before a migration that adds an optional argument (a note, updating the original) is applied, the
  // function does not know it: do the action without it.
  const optional = ['p_note', 'p_update_plan', 'p_price'];
  if (error && args && optional.some((k) => k in args) && /could not find the function/i.test(error.message)) {
    const rest = Object.fromEntries(Object.entries(args).filter(([k]) => !optional.includes(k)));
    ({ data, error } = await supabase.rpc(fn, rest));
  }
  if (error) throw new Error(translateError(error.message));
  return data as T;
}

const shiftArgs = (night: string, slot: Slot) => ({ p_night: night, p_slot: slot });
/** Sent only when there is a note, so calls also work before the swap-notes migration is applied. */
const noteArg = (note?: string) => (note?.trim() ? { p_note: note.trim() } : {});
/** Sent only with an amount, so calls also work before the paid-swaps migration is applied. */
const priceArg = (price?: number | null) => (price ? { p_price: price } : {});

/** A roster name in the admin's names panel: what its account has set up, or a phone added for it. */
export interface NameDetail {
  name: string;
  has_phone: boolean;
  has_push: boolean;
  /** The phone an admin added for a name without an account. */
  added_phone?: string | null;
}

export interface GuardReminder {
  enabled: boolean;
  /** "HH:MM", Israel time. */
  send_time: string;
  template: string;
}

export const api = {
  rosterNames: () => call<RosterName[]>('roster_names'),
  claimName: (name: string) => call('claim_name', { p_name: name }),

  takeShift: (night: string, slot: Slot) => call('take_shift', shiftArgs(night, slot)),
  /** Saves changes to the roster together, without approval. Returns the edit's id, for undoing it. */
  editRoster: (changes: RosterChange[]) =>
    call<string>('edit_roster', { p_changes: changes.map(({ night, slot, from, to }) => ({ night, slot, from, to })) }),
  undoRosterEdit: (edit: string) => call('undo_roster_edit', { p_edit: edit }),
  requestSwap: (night: string, slot: Slot, note?: string, price?: number | null) =>
    call('request_swap', { ...shiftArgs(night, slot), ...noteArg(note), ...priceArg(price) }),
  cancelSwapRequest: (night: string, slot: Slot) => call('cancel_swap_request', shiftArgs(night, slot)),
  offerSwap: (night: string, slot: Slot, note?: string) =>
    call<number>('offer_swap', { ...shiftArgs(night, slot), ...noteArg(note) }),
  withdrawOffer: (offerId: number) => call('withdraw_offer', { p_offer_id: offerId }),
  acceptOffer: (offerId: number) => call('accept_offer', { p_offer_id: offerId }),
  declineOffer: (offerId: number) => call('decline_offer', { p_offer_id: offerId }),
  sendSwapRequest: (
    night: string,
    slot: Slot,
    give: { night: string; slot: Slot } | null,
    note?: string,
    price?: number | null,
  ) =>
    call<number>('send_swap_request', {
      ...shiftArgs(night, slot),
      p_give_night: give?.night ?? null,
      p_give_slot: give?.slot ?? null,
      ...noteArg(note),
      ...priceArg(price),
    }),
  savePushSubscription: (endpoint: string, p256dh: string, auth: string) =>
    call('save_push_subscription', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth }),
  deletePushSubscription: (endpoint: string) => call('delete_push_subscription', { p_endpoint: endpoint }),
  myPushSettings: () =>
    call<{ devices: number; reminders: boolean }[]>('my_push_settings').then((rows) => rows[0] ?? null),
  setPushReminders: (on: boolean) => call('set_push_reminders', { p_on: on }),
  sendTestPush: () => call('send_test_push'),
  withdrawSwapRequest: (requestId: number) => call('withdraw_swap_request', { p_request_id: requestId }),
  acceptSwapRequest: (requestId: number) => call('accept_swap_request', { p_request_id: requestId }),
  declineSwapRequest: (requestId: number) => call('decline_swap_request', { p_request_id: requestId }),

  adminSetAssignee: (night: string, slot: Slot, name: string | null, updatePlan = false) =>
    call('admin_set_assignee', {
      ...shiftArgs(night, slot),
      p_name: name ?? '',
      ...(updatePlan ? { p_update_plan: true } : {}),
    }),
  adminSetPlan: (rows: { night: string; slot: Slot; name: string | null }[]) =>
    call<number>('admin_set_plan', { p_rows: rows }),
  adminImport: (rows: ImportRow[]) => call<number>('admin_import', { p_rows: rows }),
  adminAddNights: (from: string, to: string) => call<number>('admin_add_nights', { p_from: from, p_to: to }),
  adminDeleteNights: (from: string, to: string) =>
    call<number>('admin_delete_nights', { p_from: from, p_to: to }),
  adminListUsers: () => call<AdminUser[]>('admin_list_users'),
  adminSetStatus: (userId: string, status: UserStatus) =>
    call('admin_set_status', { p_user_id: userId, p_status: status }),
  adminSetAdmin: (userId: string, isAdmin: boolean) =>
    call('admin_set_admin', { p_user_id: userId, p_is_admin: isAdmin }),
  adminSetUserName: (userId: string, name: string, renameShifts: boolean) =>
    call('admin_set_user_name', { p_user_id: userId, p_name: name, p_rename_shifts: renameShifts }),
  adminActAs: (userId: string | null) => call<string | null>('admin_act_as', { p_user_id: userId }),
  /** The user the admin is acting as, or null (also before the act-as migration is applied). */
  myActAs: () => call<string | null>('my_act_as').catch(() => null),
  // Acting for a roster name with no account; before that migration it is missing (view only then).
  adminActAsName: (name: string) => call<string>('admin_act_as_name', { p_name: name }),
  myActAsName: () => call<string | null>('my_act_as_name').catch(() => null),
  adminDeleteUser: (userId: string) => call('admin_delete_user', { p_user_id: userId }),
  /** Renames a roster name everywhere; to a name already on the roster, merges the two. Returns the shifts moved. */
  adminRenameName: (from: string, to: string) => call<number>('admin_rename_name', { p_from: from, p_to: to }),
  setMyPhone: (phone: string) => call<string | null>('set_my_phone', { p_phone: phone }),
  myPhone: () => call<string | null>('my_phone'),
  /** Roster names with a phone (approved members only); empty before the member-phones migration. */
  // Before the inbox migration the function does not exist: null hides the bell.
  myNotifications: () => call<AppNotification[]>('my_notifications').catch(() => null),
  markNotificationsRead: () => call('mark_notifications_read'),
  // The technical contact (one admin); null when none is set, or before the tech-support migration.
  supportContact: () =>
    call<{ user_id: string; name: string | null; phone: string | null }[]>('support_contact').then(
      (rows) => rows[0] ?? null,
      () => null,
    ),
  adminSetSupport: (userId: string | null) => call('admin_set_support', { p_user_id: userId }),
  // Google Calendar sync from the server; null before that migration (the browser sync is used then).
  myGcalStatus: () =>
    call<{ connected: boolean; google_email: string | null; last_sync_at: string | null; last_error: string | null }[]>(
      'my_gcal_status',
    ).then((rows) => rows[0] ?? null, () => null),
  /** Calls the gcal edge function with the user's session. */
  gcal: async (body: object): Promise<{ ok?: boolean; error?: string; changes?: number; removed?: number }> => {
    const { data, error } = await supabase.functions.invoke('gcal', { body });
    if (error) {
      // The function answers errors as JSON too; read it when there is one.
      const context = (error as { context?: Response }).context;
      const parsed = context ? await context.json().catch(() => null) : null;
      if (parsed?.error) return parsed;
      throw new Error('שירות הסנכרון לא זמין כרגע. כדאי לנסות שוב מאוחר יותר.');
    }
    return data;
  },
  // Which admin notices this admin gets; null before that migration (the setting is hidden then).
  myAdminNotify: () =>
    call<{ new_users: boolean }[]>('my_admin_notify').then((rows) => rows[0] ?? null, () => null),
  setAdminNotify: (newUsers: boolean) => call('set_admin_notify', { p_new_users: newUsers }),
  // This admin's own WhatsApp reminder for the night's guards; null before that migration (hidden then).
  myGuardReminder: () =>
    call<GuardReminder[]>('my_guard_reminder').then((rows) => rows[0] ?? null, () => null),
  setGuardReminder: (r: GuardReminder) =>
    call('set_guard_reminder', { p_enabled: r.enabled, p_send_time: r.send_time, p_template: r.template }),
  // Per roster name with an account: has a phone, has phone notifications; and names without an account that
  // have a phone an admin added (added_phone). Null before that migration.
  adminNameDetails: () =>
    call<NameDetail[]>('admin_name_details').catch(() => null),
  /** A name with an account gets the phone in the account; one without, until it has one. */
  adminSetNamePhone: (name: string, phone: string) =>
    call<string | null>('admin_set_name_phone', { p_name: name, p_phone: phone }),
  memberPhones: () => call<{ name: string; phone: string }[]>('member_phones').catch(() => []),
  adminContacts: () => call<AdminContact[]>('admin_contacts'),
  myCalendarToken: () => call<string>('my_calendar_token'),
  resetCalendarToken: () => call<string>('reset_calendar_token'),
};
