import { USER_ROLES } from '@gym/shared';
import { describe, expect, it } from 'vitest';
import { mayEnter, ROLE_HOME, type Area } from './areas';

describe('areas', () => {
  it.each(USER_ROLES)('sends %s home to an area they may enter', (role) => {
    const home = ROLE_HOME[role].slice(1) as Area;

    expect(mayEnter(home, role)).toBe(true);
  });

  it('never lets members into the staff areas', () => {
    expect(mayEnter('admin', 'member')).toBe(false);
    expect(mayEnter('reception', 'member')).toBe(false);
  });

  it('keeps staff out of the member app', () => {
    for (const role of USER_ROLES.filter((candidate) => candidate !== 'member')) {
      expect(mayEnter('app', role)).toBe(false);
    }
  });
});
