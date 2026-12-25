import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { isCurrentPath, NavLink } from './nav-link';

vi.mock('next/navigation', () => ({ usePathname: () => '/admin/members' }));

describe('NavLink', () => {
  it('marks the current section for assistive technology', () => {
    render(
      <>
        <NavLink href="/admin" exact>
          Overview
        </NavLink>
        <NavLink href="/admin/members">Members</NavLink>
      </>,
    );

    expect(screen.getByRole('link', { name: 'Members' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current');
  });

  it.each([
    ['/admin/members/42', '/admin/members', false, true],
    ['/admin/membership', '/admin/members', false, false],
    ['/admin/members', '/admin', true, false],
    ['/admin', '/admin', true, true],
  ])('%s is inside %s (exact %s): %s', (pathname, href, exact, expected) => {
    expect(isCurrentPath(pathname, href, exact)).toBe(expected);
  });
});
