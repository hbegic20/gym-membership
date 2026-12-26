import {
  DEVICE_KINDS,
  STAFF_ROLES,
  type DeviceKind,
  type StaffRole,
  type UserRole,
} from '@gym/shared';
import { SetMetadata } from '@nestjs/common';

export const ACCESS_RULE = 'gym:access-rule';

export type UserAccessRule =
  | { kind: 'public' }
  | { kind: 'signed-in' }
  | { kind: 'staff'; roles: readonly StaffRole[] }
  | { kind: 'member' };

export interface DeviceAccessRule {
  kind: 'device';
  kinds: readonly DeviceKind[];
}

export type AccessRule = UserAccessRule | DeviceAccessRule;

export type AccessDecision = 'allow' | 'unauthenticated' | 'forbidden' | 'undeclared';

export const Public = () => SetMetadata(ACCESS_RULE, { kind: 'public' } satisfies AccessRule);

export const SignedIn = () => SetMetadata(ACCESS_RULE, { kind: 'signed-in' } satisfies AccessRule);

export const Roles = (...roles: [StaffRole, ...StaffRole[]]) =>
  SetMetadata(ACCESS_RULE, { kind: 'staff', roles } satisfies AccessRule);

export const AnyStaff = () =>
  SetMetadata(ACCESS_RULE, { kind: 'staff', roles: STAFF_ROLES } satisfies AccessRule);

export const MemberOnly = () => SetMetadata(ACCESS_RULE, { kind: 'member' } satisfies AccessRule);

export const DeviceToken = (...kinds: DeviceKind[]) =>
  SetMetadata(ACCESS_RULE, {
    kind: 'device',
    kinds: kinds.length > 0 ? kinds : DEVICE_KINDS,
  } satisfies AccessRule);

export function decideAccess(
  rule: UserAccessRule | undefined,
  role: UserRole | null,
): AccessDecision {
  if (!rule) {
    return 'undeclared';
  }
  if (rule.kind === 'public') {
    return 'allow';
  }
  if (role === null) {
    return 'unauthenticated';
  }
  switch (rule.kind) {
    case 'signed-in':
      return 'allow';
    case 'member':
      return role === 'member' ? 'allow' : 'forbidden';
    case 'staff':
      return (rule.roles as readonly UserRole[]).includes(role) ? 'allow' : 'forbidden';
  }
}
