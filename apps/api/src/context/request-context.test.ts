import { ClsServiceManager } from 'nestjs-cls';
import { describe, expect, it } from 'vitest';
import { RequestContext } from './request-context';

const GYM_A = '019b1a2c-3d4e-7f00-8a00-00000000000a';
const GYM_B = '019b1a2c-3d4e-7f00-8a00-00000000000b';
const cls = ClsServiceManager.getClsService();
const context = new RequestContext(cls);

describe('RequestContext', () => {
  it('throws when no gym was resolved, so a query can never run without one', async () => {
    await cls.run(async () => {
      expect(() => context.orgId).toThrow('No gym in the request context');
    });
  });

  it('throws outside of any request', () => {
    expect(() => context.orgId).toThrow('No gym in the request context');
    expect(context.userId).toBeUndefined();
  });

  it('returns the gym, user and role a guard entered', async () => {
    await cls.run(async () => {
      context.enter({ orgId: GYM_A, userId: 'user-1', role: 'reception' });

      expect([context.orgId, context.userId, context.role]).toEqual([GYM_A, 'user-1', 'reception']);
    });
  });

  it('returns the gym and device a device token entered, with no user', async () => {
    await cls.run(async () => {
      context.enter({ orgId: GYM_A, deviceId: 'device-1' });

      expect([context.orgId, context.deviceId, context.userId]).toEqual([
        GYM_A,
        'device-1',
        undefined,
      ]);
    });
  });

  it('keeps two concurrent requests apart', async () => {
    const seen = await Promise.all(
      [GYM_A, GYM_B].map((orgId) =>
        cls.run(async () => {
          context.enter({ orgId });
          await new Promise((resolve) => setTimeout(resolve, orgId === GYM_A ? 20 : 0));
          return context.orgId;
        }),
      ),
    );

    expect(seen).toEqual([GYM_A, GYM_B]);
  });

  it('refuses to switch a request to another gym', async () => {
    await cls.run(async () => {
      context.enter({ orgId: GYM_A });

      expect(() => context.enter({ orgId: GYM_B })).toThrow('already entered');
      expect(context.orgId).toBe(GYM_A);
    });
  });

  it('refuses to change the user or role of a request', async () => {
    await cls.run(async () => {
      context.enter({ orgId: GYM_A, userId: 'member-1', role: 'member' });

      expect(() => context.enter({ orgId: GYM_A, userId: 'owner-1', role: 'owner' })).toThrow(
        'already entered',
      );
      expect([context.userId, context.role]).toEqual(['member-1', 'member']);
    });
  });

  it('cannot be entered outside a request', () => {
    expect(() => context.enter({ orgId: GYM_A })).toThrow();
  });
});
