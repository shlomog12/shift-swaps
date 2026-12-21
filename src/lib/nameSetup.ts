import { sameName } from './hooks';

/** What a roster name has set up: an account, a phone, phone notifications. */
export interface NameSetup {
  account: boolean;
  phone: boolean;
  push: boolean;
}

export type SetupFilter = 'all' | 'no-account' | 'no-phone' | 'no-push';

export const SETUP_FILTERS: { id: SetupFilter; label: string }[] = [
  { id: 'all', label: 'הכול' },
  { id: 'no-account', label: 'לא התחברו' },
  { id: 'no-phone', label: 'בלי טלפון' },
  { id: 'no-push', label: 'בלי התראות' },
];

/** A name's setup, from whether it was claimed, the admin's per-name details and the phones admins added. */
export function setupOf(
  name: string,
  claimed: boolean,
  details: { name: string; has_phone: boolean; has_push: boolean }[],
  namePhones: { name: string }[] = [],
): NameSetup {
  const found = claimed ? details.find((d) => sameName(d.name, name)) : undefined;
  const added = namePhones.some((p) => sameName(p.name, name));
  return { account: claimed, phone: Boolean(found?.has_phone) || added, push: Boolean(found?.has_push) };
}

/** 972501234567 -> 050-1234567; other countries as +<number>. */
export function localPhone(phone: string): string {
  if (!phone.startsWith('972')) return `+${phone}`;
  const local = `0${phone.slice(3)}`;
  return `${local.slice(0, 3)}-${local.slice(3)}`;
}

export function matchesSetup(setup: NameSetup, filter: SetupFilter): boolean {
  switch (filter) {
    case 'no-account':
      return !setup.account;
    case 'no-phone':
      return !setup.phone;
    case 'no-push':
      return !setup.push;
    default:
      return true;
  }
}

/** A list to paste in the group, e.g. asking who has not signed in yet to do so. */
export function setupListText(filter: SetupFilter, names: string[]): string {
  const title = SETUP_FILTERS.find((f) => f.id === filter)?.label ?? '';
  return `${title} (${names.length}):\n${names.join('\n')}`;
}
