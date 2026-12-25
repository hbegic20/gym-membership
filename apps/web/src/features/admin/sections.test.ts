import { USER_ROLES } from '@gym/shared';
import { describe, expect, it } from 'vitest';
import { AREA_ROLES } from '@/features/auth/areas';
import { maySee, sectionsFor } from './sections';

describe('admin sections', () => {
  it('only lists sections for roles that may enter the admin area', () => {
    for (const role of USER_ROLES) {
      if (!AREA_ROLES.admin.includes(role)) {
        expect(sectionsFor(role)).toEqual([]);
      }
    }
  });

  it('shows members to the owner only, matching the API roles that admin users have', () => {
    expect(maySee('members', 'owner')).toBe(true);
    expect(maySee('members', 'trainer')).toBe(false);
    expect(maySee('overview', 'trainer')).toBe(true);
  });
});
