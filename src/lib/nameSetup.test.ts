import { describe, expect, it } from 'vitest';
import { localPhone, matchesSetup, setupListText, setupOf } from './nameSetup';

const details = [
  { name: 'כהן', has_phone: true, has_push: false },
  { name: 'Levi', has_phone: false, has_push: false },
];

describe('setupOf', () => {
  it('reads the details of a claimed name, ignoring letter case', () => {
    expect(setupOf('כהן', true, details)).toEqual({ account: true, phone: true, push: false });
    expect(setupOf('levi', true, details)).toEqual({ account: true, phone: false, push: false });
  });

  it('counts a phone an admin added for a name without an account', () => {
    const added = [...details, { name: 'דהן', has_phone: true, has_push: false, added_phone: '972521112233' }];
    expect(setupOf('דהן', false, added)).toEqual({ account: false, phone: true, push: false });
  });

  it('has nothing for a name nobody claimed', () => {
    expect(setupOf('כהן', false, details)).toEqual({ account: false, phone: false, push: false });
  });
});

describe('matchesSetup', () => {
  const s = { account: true, phone: true, push: false };
  it('filters by what is missing', () => {
    expect(matchesSetup(s, 'all')).toBe(true);
    expect(matchesSetup(s, 'no-account')).toBe(false);
    expect(matchesSetup(s, 'no-phone')).toBe(false);
    expect(matchesSetup(s, 'no-push')).toBe(true);
  });
});

describe('setupListText', () => {
  it('titles the list with the filter and count', () => {
    expect(setupListText('no-phone', ['א', 'ב'])).toBe('בלי טלפון (2):\nא\nב');
  });
});

describe('localPhone', () => {
  it('shows Israeli numbers the local way', () => {
    expect(localPhone('972521112233')).toBe('052-1112233');
    expect(localPhone('12125551234')).toBe('+12125551234');
  });
});
