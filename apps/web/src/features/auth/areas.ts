import type { UserRole } from '@gym/shared';

export const AREAS = ['admin', 'reception', 'app'] as const;
export type Area = (typeof AREAS)[number];

export const ROLE_HOME: Record<UserRole, `/${Area}`> = {
  owner: '/admin',
  trainer: '/admin',
  reception: '/reception',
  member: '/app',
};

export const AREA_ROLES: Record<Area, readonly UserRole[]> = {
  admin: ['owner', 'trainer'],
  reception: ['owner', 'reception'],
  app: ['member'],
};

export function mayEnter(area: Area, role: UserRole): boolean {
  return AREA_ROLES[area].includes(role);
}
