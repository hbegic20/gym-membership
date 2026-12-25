import type { UserRole } from '@gym/shared';

export const ADMIN_SECTIONS = [
  { key: 'overview', href: '/admin', exact: true, roles: ['owner', 'trainer'] },
  { key: 'members', href: '/admin/members', exact: false, roles: ['owner'] },
] as const satisfies readonly {
  key: string;
  href: string;
  exact: boolean;
  roles: readonly UserRole[];
}[];

export type AdminSection = (typeof ADMIN_SECTIONS)[number]['key'];

export function sectionsFor(role: UserRole) {
  return ADMIN_SECTIONS.filter((section) => (section.roles as readonly UserRole[]).includes(role));
}

export function maySee(section: AdminSection, role: UserRole): boolean {
  return sectionsFor(role).some((candidate) => candidate.key === section);
}
