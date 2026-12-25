import { auditLog, createDatabase, type DatabaseConnection } from '@gym/db';
import type { Plan } from '@gym/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { and, asc, eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { signInAs } from './auth-helpers';
import { FakeEmailSender } from './fake-email-sender';
import { APP_URL, startApp, testConfig } from './test-app';
import { createTestGym, type TestGym } from './test-gym';

const inbox = new FakeEmailSender();
let app: NestExpressApplication;
let owner: DatabaseConnection;
let gym: TestGym;
let otherGym: TestGym;
let ownerCookie: string;
let ownerId: string;
let receptionCookie: string;
let memberCookie: string;
let otherOwnerCookie: string;
let sequence = 0;

const server = () => app.getHttpServer();
const MISSING_ID = '019b1a2c-3d4e-7f00-8a00-0000000000ff';

const as = (cookie: string) => ({
  get: (path: string) => request(server()).get(`/api/v1${path}`).set('Cookie', cookie),
  post: (path: string, body?: object) =>
    request(server())
      .post(`/api/v1${path}`)
      .set('Cookie', cookie)
      .set('Origin', APP_URL)
      .send(body),
  patch: (path: string, body: object) =>
    request(server())
      .patch(`/api/v1${path}`)
      .set('Cookie', cookie)
      .set('Origin', APP_URL)
      .send(body),
});

function uniqueName(base = 'Monthly'): string {
  sequence += 1;
  return `${base} ${sequence}`;
}

async function createPlan(cookie = ownerCookie, name = uniqueName()): Promise<Plan> {
  const response = await as(cookie)
    .post('/plans', { name, priceFeninga: 5000, type: 'days', length: 30 })
    .expect(201);
  return response.body as Plan;
}

async function auditOf(planId: string) {
  return owner.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, 'plan'), eq(auditLog.entityId, planId)))
    .orderBy(asc(auditLog.at), asc(auditLog.id));
}

beforeAll(async () => {
  app = await startApp(testConfig(), inbox);
  owner = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 2 });
  gym = await createTestGym();
  otherGym = await createTestGym('Other Gym');
  const signedInOwner = await signInAs(server(), inbox, gym, 'owner');
  ownerCookie = signedInOwner.cookie;
  ownerId = signedInOwner.id;
  receptionCookie = (await signInAs(server(), inbox, gym, 'reception')).cookie;
  memberCookie = (await signInAs(server(), inbox, gym, 'member')).cookie;
  otherOwnerCookie = (await signInAs(server(), inbox, otherGym, 'owner')).cookie;
});

afterAll(async () => {
  await app.close();
  await owner.close();
});

describe('creating a plan', () => {
  it('creates the plan, returns it and audits who did it', async () => {
    const name = uniqueName();
    const plan = await createPlan(ownerCookie, name);

    expect(plan).toEqual({
      id: expect.any(String),
      name,
      priceFeninga: 5000,
      type: 'days',
      length: 30,
      validDays: null,
      archivedAt: null,
    });
    const [entry] = await auditOf(plan.id);
    expect(entry).toMatchObject({
      orgId: gym.id,
      actorId: ownerId,
      action: 'create',
      before: null,
      after: plan,
    });
  });

  it('creates a visits plan with how many days it stays valid', async () => {
    const response = await as(ownerCookie)
      .post('/plans', {
        name: uniqueName('12 visits'),
        priceFeninga: 4000,
        type: 'visits',
        length: 12,
        validDays: 60,
      })
      .expect(201);

    expect(response.body).toMatchObject({ type: 'visits', length: 12, validDays: 60 });
  });

  it('trims the name', async () => {
    const name = uniqueName();
    const plan = await createPlan(ownerCookie, `  ${name}  `);

    expect(plan.name).toBe(name);
  });

  it.each([
    ['a price in decimals', { priceFeninga: 49.99 }],
    ['a negative price', { priceFeninga: -1 }],
    ['an unknown type', { type: 'weeks' }],
    ['too many days', { length: 367 }],
    ['a validity on a days plan', { validDays: 30 }],
    ['a visits plan without a validity', { type: 'visits', length: 12 }],
    ['an empty name', { name: '   ' }],
    ['an unknown field', { orgId: MISSING_ID }],
  ])('rejects %s', async (_case, overrides) => {
    const response = await as(ownerCookie)
      .post('/plans', {
        name: uniqueName(),
        priceFeninga: 5000,
        type: 'days',
        length: 30,
        ...overrides,
      })
      .expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });

  it('refuses a second active plan with the same name in any letter case', async () => {
    const name = uniqueName();
    await createPlan(ownerCookie, name);

    const response = await as(ownerCookie)
      .post('/plans', { name: name.toUpperCase(), priceFeninga: 6000, type: 'days', length: 30 })
      .expect(409);

    expect(response.body).toMatchObject({ code: 'PLAN_NAME_TAKEN', details: { field: 'name' } });
  });

  it('creates only one plan when the same name is sent twice at once', async () => {
    const name = uniqueName();
    const body = { name, priceFeninga: 5000, type: 'days', length: 30 };

    const statuses = await Promise.all([
      as(ownerCookie).post('/plans', body),
      as(ownerCookie).post('/plans', body),
    ]).then((responses) => responses.map((response) => response.status).sort());

    expect(statuses).toEqual([201, 409]);
  });

  it('lets another gym use the same name', async () => {
    const name = uniqueName();
    await createPlan(ownerCookie, name);

    await createPlan(otherOwnerCookie, name);
  });

  it('allows the name again once the old plan is archived', async () => {
    const name = uniqueName();
    const old = await createPlan(ownerCookie, name);
    await as(ownerCookie).post(`/plans/${old.id}/archive`).expect(200);

    await createPlan(ownerCookie, name);
  });
});

describe('listing plans', () => {
  it('shows active plans by default and archived ones when asked', async () => {
    const active = await createPlan();
    const archived = await createPlan();
    await as(ownerCookie).post(`/plans/${archived.id}/archive`).expect(200);

    const activeOnly = await as(receptionCookie).get('/plans').expect(200);
    const all = await as(receptionCookie).get('/plans?includeArchived=true').expect(200);

    const idsOf = (body: { items: Plan[] }) => body.items.map((plan) => plan.id);
    expect(idsOf(activeOnly.body)).toContain(active.id);
    expect(idsOf(activeOnly.body)).not.toContain(archived.id);
    expect(idsOf(all.body)).toEqual(expect.arrayContaining([active.id, archived.id]));
  });

  it('rejects an unknown filter', async () => {
    await as(ownerCookie).get('/plans?orgId=x').expect(400);
  });
});

describe('changing a plan', () => {
  it('changes the price and audits before and after', async () => {
    const plan = await createPlan();

    const response = await as(ownerCookie)
      .patch(`/plans/${plan.id}`, { priceFeninga: 5500 })
      .expect(200);

    expect(response.body).toEqual({ ...plan, priceFeninga: 5500 });
    const entries = await auditOf(plan.id);
    expect(entries.map((entry) => entry.action)).toEqual(['create', 'update']);
    expect(entries[1]).toMatchObject({
      actorId: ownerId,
      before: { priceFeninga: 5000 },
      after: { priceFeninga: 5500 },
    });
  });

  it('does not let the type or length change, since memberships were sold on them', async () => {
    const plan = await createPlan();

    await as(ownerCookie).patch(`/plans/${plan.id}`, { length: 60 }).expect(400);
  });

  it('refuses a name another active plan has', async () => {
    const taken = await createPlan();
    const plan = await createPlan();

    const response = await as(ownerCookie)
      .patch(`/plans/${plan.id}`, { name: taken.name })
      .expect(409);

    expect(response.body.code).toBe('PLAN_NAME_TAKEN');
  });

  it('refuses to change an archived plan', async () => {
    const plan = await createPlan();
    await as(ownerCookie).post(`/plans/${plan.id}/archive`).expect(200);

    const response = await as(ownerCookie)
      .patch(`/plans/${plan.id}`, { priceFeninga: 100 })
      .expect(409);

    expect(response.body.code).toBe('PLAN_ARCHIVED');
  });
});

describe('archiving and restoring', () => {
  it('archives and restores once, and repeating either changes nothing', async () => {
    const plan = await createPlan();

    const archived = await as(ownerCookie).post(`/plans/${plan.id}/archive`).expect(200);
    const again = await as(ownerCookie).post(`/plans/${plan.id}/archive`).expect(200);
    await as(ownerCookie).post(`/plans/${plan.id}/restore`).expect(200);
    const restored = await as(ownerCookie).post(`/plans/${plan.id}/restore`).expect(200);

    expect(archived.body.archivedAt).toEqual(expect.any(String));
    expect(again.body.archivedAt).toBe(archived.body.archivedAt);
    expect(restored.body.archivedAt).toBeNull();
    const entries = await auditOf(plan.id);
    expect(entries.map((entry) => entry.action)).toEqual(['create', 'archive', 'restore']);
  });

  it('refuses to restore a plan whose name is now used by an active plan', async () => {
    const name = uniqueName();
    const old = await createPlan(ownerCookie, name);
    await as(ownerCookie).post(`/plans/${old.id}/archive`).expect(200);
    await createPlan(ownerCookie, name);

    const response = await as(ownerCookie).post(`/plans/${old.id}/restore`).expect(409);

    expect(response.body.code).toBe('PLAN_NAME_TAKEN');
  });
});

describe('who may do what', () => {
  it('lets reception read plans but not change them', async () => {
    const plan = await createPlan();

    await as(receptionCookie).get(`/plans/${plan.id}`).expect(200);
    await as(receptionCookie)
      .post('/plans', { name: uniqueName(), priceFeninga: 1, type: 'days', length: 1 })
      .expect(403);
    await as(receptionCookie).patch(`/plans/${plan.id}`, { priceFeninga: 1 }).expect(403);
    await as(receptionCookie).post(`/plans/${plan.id}/archive`).expect(403);
    await as(receptionCookie).post(`/plans/${plan.id}/restore`).expect(403);
  });

  it('keeps members and signed-out visitors out', async () => {
    await as(memberCookie).get('/plans').expect(403);
    await request(server()).get('/api/v1/plans').expect(401);
  });
});

describe('org isolation', () => {
  it('never shows or changes a plan of another gym', async () => {
    const plan = await createPlan();

    const list = await as(otherOwnerCookie).get('/plans?includeArchived=true').expect(200);
    expect((list.body as { items: Plan[] }).items.map((item) => item.id)).not.toContain(plan.id);

    for (const response of [
      as(otherOwnerCookie).get(`/plans/${plan.id}`),
      as(otherOwnerCookie).patch(`/plans/${plan.id}`, { priceFeninga: 1 }),
      as(otherOwnerCookie).post(`/plans/${plan.id}/archive`),
      as(otherOwnerCookie).post(`/plans/${plan.id}/restore`),
    ]) {
      expect((await response.expect(404)).body.code).toBe('PLAN_NOT_FOUND');
    }
    const unchanged = await as(ownerCookie).get(`/plans/${plan.id}`).expect(200);
    expect(unchanged.body).toEqual(plan);
    expect(await auditOf(plan.id)).toHaveLength(1);
  });

  it('answers the same for a plan that does not exist', async () => {
    const response = await as(ownerCookie).get(`/plans/${MISSING_ID}`).expect(404);

    expect(response.body.code).toBe('PLAN_NOT_FOUND');
  });

  it('rejects an id that is not a UUID before touching the database', async () => {
    const response = await as(ownerCookie).get('/plans/not-a-uuid').expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });
});
