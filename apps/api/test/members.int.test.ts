import { auditLog, createDatabase, members, type DatabaseConnection } from '@gym/db';
import type { Member, MemberList } from '@gym/shared';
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
let trainerCookie: string;
let memberCookie: string;
let otherOwnerCookie: string;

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

async function createMember(
  cookie = receptionCookie,
  body: { name: string; phone?: string } = { name: 'Alex Adams' },
): Promise<Member> {
  const response = await as(cookie).post('/members', body).expect(201);
  return response.body as Member;
}

async function list(cookie: string, query: Record<string, string> = {}): Promise<MemberList> {
  const response = await as(cookie)
    .get(`/members?${new URLSearchParams(query).toString()}`)
    .expect(200);
  return response.body as MemberList;
}

async function search(q: string, cookie = receptionCookie): Promise<string[]> {
  const page = await list(cookie, { q, limit: '100' });
  return page.items.map((member) => member.id);
}

async function auditOf(memberId: string) {
  return owner.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, 'member'), eq(auditLog.entityId, memberId)))
    .orderBy(asc(auditLog.at), asc(auditLog.id));
}

async function freshGym(): Promise<{ gym: TestGym; cookie: string }> {
  const created = await createTestGym('Counting Gym');
  return { gym: created, cookie: (await signInAs(server(), inbox, created, 'owner')).cookie };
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
  trainerCookie = (await signInAs(server(), inbox, gym, 'trainer')).cookie;
  memberCookie = (await signInAs(server(), inbox, gym, 'member')).cookie;
  otherOwnerCookie = (await signInAs(server(), inbox, otherGym, 'owner')).cookie;
});

afterAll(async () => {
  await app.close();
  await owner.close();
});

describe('adding a member', () => {
  it('adds a pending member, returns it and audits who did it', async () => {
    const member = await createMember(ownerCookie, { name: '  Alex Adams ', phone: '061 123 456' });

    expect(member).toEqual({
      id: expect.any(String),
      memberNumber: expect.any(Number),
      name: 'Alex Adams',
      phone: '061 123 456',
      photoUrl: null,
      status: 'pending',
      paidUntil: null,
      hasLogin: false,
      createdAt: expect.any(String),
    });
    const [entry] = await auditOf(member.id);
    expect(entry).toMatchObject({
      orgId: gym.id,
      actorId: ownerId,
      action: 'create',
      before: null,
      after: member,
    });
  });

  it('numbers members 1, 2, 3 in each gym on its own', async () => {
    const first = await freshGym();
    const second = await freshGym();

    const numbers = [];
    for (const cookie of [first.cookie, first.cookie, second.cookie, first.cookie]) {
      numbers.push((await createMember(cookie)).memberNumber);
    }

    expect(numbers).toEqual([1, 2, 1, 3]);
  });

  it('gives ten members added at once ten different numbers in a row', async () => {
    const counting = await freshGym();

    const created = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        as(counting.cookie).post('/members', { name: `Member ${index}` }),
      ),
    );

    expect(created.map((response) => response.status)).toEqual(Array(10).fill(201));
    const numbers = created.map((response) => (response.body as Member).memberNumber);
    expect(numbers.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it.each([
    ['an empty name', { name: '   ' }],
    ['a phone with letters', { name: 'Alex Adams', phone: 'call me' }],
    ['a status', { name: 'Alex Adams', status: 'active' }],
    ['a member number', { name: 'Alex Adams', memberNumber: 1 }],
    ['a gym', { name: 'Alex Adams', orgId: MISSING_ID }],
  ])('rejects %s', async (_case, body) => {
    const response = await as(receptionCookie).post('/members', body).expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });
});

describe('listing and searching members', () => {
  let listing: { gym: TestGym; cookie: string };
  let names: string[];

  beforeAll(async () => {
    listing = await freshGym();
    names = ['dina Dizdar', 'Ana Alić', 'Cora Clark', 'bob Brown', 'Emir Eminović'];
    for (const name of names) {
      await createMember(listing.cookie, { name });
    }
  });

  it('sorts by name in any letter case and pages without gaps or repeats', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page: MemberList = await list(listing.cookie, {
        limit: '2',
        ...(cursor ? { cursor } : {}),
      });
      seen.push(...page.items.map((member) => member.name));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor);

    expect(seen).toEqual(['Ana Alić', 'bob Brown', 'Cora Clark', 'dina Dizdar', 'Emir Eminović']);
    expect(pages).toBe(3);
  });

  it('pages members who share a name by id', async () => {
    const twins = await freshGym();
    const created = [];
    for (let index = 0; index < 3; index += 1) {
      created.push(await createMember(twins.cookie, { name: 'Sam Smith' }));
    }

    const first = await list(twins.cookie, { limit: '2' });
    const second = await list(twins.cookie, { limit: '2', cursor: first.nextCursor ?? '' });

    const ids = [...first.items, ...second.items].map((member) => member.id);
    expect(ids).toEqual(created.map((member) => member.id).sort());
    expect(second.nextCursor).toBeNull();
  });

  it('pages past a member with the longest name in letters with diacritics', async () => {
    const long = await freshGym();
    const longName = `B${'ž'.repeat(118)}"`;
    for (const name of ['Ana Alić', longName, 'Zara Zec']) {
      await createMember(long.cookie, { name });
    }

    const first = await list(long.cookie, { limit: '2' });
    const second = await list(long.cookie, { limit: '2', cursor: first.nextCursor ?? '' });

    expect(first.items.map((member) => member.name)).toEqual(['Ana Alić', longName]);
    expect(second.items.map((member) => member.name)).toEqual(['Zara Zec']);
  });

  it.each([
    ['a cursor that is not ours', 'not-a-cursor'],
    ['a cursor of the wrong shape', Buffer.from('{"afterId":1}').toString('base64url')],
  ])('rejects %s', async (_case, cursor) => {
    const response = await as(receptionCookie).get(`/members?cursor=${cursor}`).expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });

  it.each([['limit=0'], ['limit=101'], ['status=gone'], ['orgId=x']])(
    'rejects the query %s',
    async (query) => {
      await as(receptionCookie).get(`/members?${query}`).expect(400);
    },
  );

  it('finds members by part of the name in any letter case', async () => {
    const alex = await createMember(receptionCookie, { name: 'Alexandra Searchable' });

    expect(await search('xandra sEARCH')).toEqual([alex.id]);
  });

  it('finds members by phone digits whatever the spacing', async () => {
    const member = await createMember(receptionCookie, {
      name: 'Phone Person',
      phone: '+387 61 987-654',
    });

    expect(await search('61987654')).toEqual([member.id]);
    expect(await search('987 654')).toEqual([member.id]);
  });

  it('finds a member by number, plain or as shown on the card', async () => {
    const member = await createMember();
    const shown = `MBR-${String(member.memberNumber).padStart(4, '0')}`;

    expect(await search(String(member.memberNumber))).toContain(member.id);
    expect(await search(shown)).toEqual([member.id]);
    expect(await search(shown.toLowerCase())).toEqual([member.id]);
  });

  it('finds a member by the email of their login', async () => {
    const member = await createMember(receptionCookie, { name: 'Has Login' });
    const login = await gym.login('member');
    await owner.db.update(members).set({ userId: login.id }).where(eq(members.id, member.id));

    expect(await search(login.email.toUpperCase())).toEqual([member.id]);
    const found = await as(receptionCookie).get(`/members/${member.id}`).expect(200);
    expect(found.body.hasLogin).toBe(true);
  });

  it('treats % and _ in a search as plain characters', async () => {
    const literal = await createMember(receptionCookie, { name: 'Percent 100% Sure' });

    expect(await search('100%')).toEqual([literal.id]);
    expect(await search('%')).toEqual([literal.id]);
    expect(await search('_')).toEqual([]);
  });

  it('filters by status', async () => {
    const pending = await list(listing.cookie, { status: 'pending' });
    const active = await list(listing.cookie, { status: 'active' });

    expect(pending.items).toHaveLength(names.length);
    expect(active.items).toEqual([]);
  });
});

describe('changing a member', () => {
  it('changes the name and audits before and after', async () => {
    const member = await createMember();

    const response = await as(receptionCookie)
      .patch(`/members/${member.id}`, { name: 'Alex Brown' })
      .expect(200);

    expect(response.body).toEqual({ ...member, name: 'Alex Brown' });
    const entries = await auditOf(member.id);
    expect(entries.map((entry) => entry.action)).toEqual(['create', 'update']);
    expect(entries[1]).toMatchObject({
      before: { name: 'Alex Adams' },
      after: { name: 'Alex Brown' },
    });
  });

  it('clears the phone with null', async () => {
    const member = await createMember(receptionCookie, {
      name: 'Alex Adams',
      phone: '061 123 456',
    });

    const response = await as(receptionCookie)
      .patch(`/members/${member.id}`, { phone: null })
      .expect(200);

    expect(response.body.phone).toBeNull();
  });

  it('writes no audit entry when nothing really changed', async () => {
    const member = await createMember();

    await as(receptionCookie).patch(`/members/${member.id}`, { name: 'Alex Adams' }).expect(200);

    expect(await auditOf(member.id)).toHaveLength(1);
  });

  it.each([
    ['the status', { status: 'active' }],
    ['the member number', { memberNumber: 1 }],
    ['nothing', {}],
  ])('refuses to change %s', async (_case, body) => {
    const member = await createMember();

    await as(receptionCookie).patch(`/members/${member.id}`, body).expect(400);
  });
});

describe('who may do what', () => {
  it('lets owner and reception read and change members', async () => {
    for (const cookie of [ownerCookie, receptionCookie]) {
      const member = await createMember(cookie);
      await as(cookie).get('/members').expect(200);
      await as(cookie).get(`/members/${member.id}`).expect(200);
      await as(cookie).patch(`/members/${member.id}`, { name: 'Sam Smith' }).expect(200);
    }
  });

  it('keeps trainers, members and signed-out visitors out', async () => {
    const member = await createMember();

    for (const cookie of [trainerCookie, memberCookie]) {
      await as(cookie).get('/members').expect(403);
      await as(cookie).get(`/members/${member.id}`).expect(403);
      await as(cookie).post('/members', { name: 'Sam Smith' }).expect(403);
      await as(cookie).patch(`/members/${member.id}`, { name: 'Sam Smith' }).expect(403);
    }
    await request(server()).get('/api/v1/members').expect(401);
  });
});

describe('org isolation', () => {
  it('never shows, finds or changes a member of another gym', async () => {
    const member = await createMember(receptionCookie, {
      name: 'Isolated Ines',
      phone: '061 555 777',
    });

    const all = await list(otherOwnerCookie, { limit: '100' });
    expect(all.items.map((item) => item.id)).not.toContain(member.id);
    for (const q of ['Isolated Ines', '061555777', String(member.memberNumber)]) {
      expect(await search(q, otherOwnerCookie)).not.toContain(member.id);
    }
    for (const response of [
      as(otherOwnerCookie).get(`/members/${member.id}`),
      as(otherOwnerCookie).patch(`/members/${member.id}`, { name: 'Taken Over' }),
    ]) {
      expect((await response.expect(404)).body.code).toBe('MEMBER_NOT_FOUND');
    }
    const unchanged = await as(receptionCookie).get(`/members/${member.id}`).expect(200);
    expect(unchanged.body).toEqual(member);
    expect(await auditOf(member.id)).toHaveLength(1);
  });

  it('does not let a cursor from one gym reveal another gym', async () => {
    const page = await list(receptionCookie, { limit: '1' });

    const other = await list(otherOwnerCookie, { cursor: page.nextCursor ?? '', limit: '100' });

    expect(other.items.map((item) => item.id)).not.toContain(page.items[0]?.id);
  });

  it('answers the same for a member that does not exist', async () => {
    const response = await as(ownerCookie).get(`/members/${MISSING_ID}`).expect(404);

    expect(response.body.code).toBe('MEMBER_NOT_FOUND');
  });

  it('rejects an id that is not a UUID before touching the database', async () => {
    const response = await as(ownerCookie).get('/members/not-a-uuid').expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });
});
