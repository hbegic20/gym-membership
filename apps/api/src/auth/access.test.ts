import { describe, expect, it } from 'vitest';
import { decideAccess, type AccessRule } from './access';

const PUBLIC: AccessRule = { kind: 'public' };
const SIGNED_IN: AccessRule = { kind: 'signed-in' };
const OWNER: AccessRule = { kind: 'staff', roles: ['owner'] };
const DESK: AccessRule = { kind: 'staff', roles: ['owner', 'reception'] };
const MEMBER: AccessRule = { kind: 'member' };

describe('decideAccess', () => {
  it.each([
    [PUBLIC, null, 'allow'],
    [PUBLIC, 'member', 'allow'],
    [SIGNED_IN, null, 'unauthenticated'],
    [SIGNED_IN, 'member', 'allow'],
    [SIGNED_IN, 'trainer', 'allow'],
    [OWNER, null, 'unauthenticated'],
    [OWNER, 'owner', 'allow'],
    [OWNER, 'reception', 'forbidden'],
    [OWNER, 'member', 'forbidden'],
    [DESK, 'reception', 'allow'],
    [DESK, 'trainer', 'forbidden'],
    [MEMBER, 'member', 'allow'],
    [MEMBER, 'owner', 'forbidden'],
    [MEMBER, null, 'unauthenticated'],
  ] as const)('%o with role %s is %s', (rule, role, decision) => {
    expect(decideAccess(rule, role)).toBe(decision);
  });

  it.each([null, 'owner', 'member'] as const)(
    'refuses a route that declares no rule, even for %s',
    (role) => {
      expect(decideAccess(undefined, role)).toBe('undeclared');
    },
  );
});
