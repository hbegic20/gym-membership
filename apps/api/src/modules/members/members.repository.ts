import { members, organizations, users, type Database, type Transaction } from '@gym/db';
import type {
  CreateMemberInput,
  Member,
  MemberListQuery,
  MemberStatus,
  UpdateMemberInput,
} from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, ilike, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import { RequestContext } from '../../context/request-context';
import { DATABASE } from '../../database/database.module';

const memberColumns = {
  id: members.id,
  memberNumber: members.memberNumber,
  name: members.name,
  phone: members.phone,
  photoUrl: members.photoUrl,
  status: members.status,
  paidUntil: sql<string | null>`(
    select max(paid.ends_on)::text from memberships as paid
    where paid.org_id = members.org_id
      and paid.member_id = members.id
      and paid.cancelled_at is null
  )`,
  hasLogin: isNotNull(members.userId).mapWith(Boolean),
  createdAt: members.createdAt,
};

type MemberRow = Omit<Member, 'createdAt'> & { createdAt: Date };

export type MemberPageQuery = Omit<MemberListQuery, 'cursor'> & {
  afterId: string | undefined;
};

export interface MemberPage {
  items: Member[];
  nextAfterId: string | null;
}

export type NewMember = CreateMemberInput & { memberNumber: number; status: MemberStatus };

const MEMBER_NUMBER_SEARCH = /^(?:mbr-?)?(\d{1,9})$/i;
const PHONE_SEARCH = /^[+0-9 ()/-]+$/;
const MIN_PHONE_SEARCH_DIGITS = 3;

function toMember(row: MemberRow): Member {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

function containing(text: string): string {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`;
}

function sortName(): SQL {
  return sql`lower(${members.name})`;
}

@Injectable()
export class MembersRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async list(query: MemberPageQuery): Promise<MemberPage> {
    const rows = await this.db
      .select(memberColumns)
      .from(members)
      .leftJoin(users, and(eq(users.orgId, members.orgId), eq(users.id, members.userId)))
      .where(
        and(
          eq(members.orgId, this.context.orgId),
          query.status ? eq(members.status, query.status) : undefined,
          query.afterId ? this.after(query.afterId) : undefined,
          query.q ? this.matching(query.q) : undefined,
        ),
      )
      .orderBy(asc(sortName()), asc(members.id))
      .limit(query.limit + 1);
    const items = rows.slice(0, query.limit).map(toMember);
    const last = items.at(-1);
    return {
      items,
      nextAfterId: rows.length > query.limit && last ? last.id : null,
    };
  }

  async find(id: string): Promise<Member | null> {
    const [row] = await this.db.select(memberColumns).from(members).where(this.byId(id)).limit(1);
    return row ? toMember(row) : null;
  }

  async findForUpdate(tx: Transaction, id: string): Promise<Member | null> {
    const [row] = await tx
      .select(memberColumns)
      .from(members)
      .where(this.byId(id))
      .limit(1)
      .for('update');
    return row ? toMember(row) : null;
  }

  async nextMemberNumber(tx: Transaction): Promise<number> {
    const [row] = await tx
      .update(organizations)
      .set({ nextMemberNumber: sql`${organizations.nextMemberNumber} + 1` })
      .where(eq(organizations.id, this.context.orgId))
      .returning({ taken: sql<number>`${organizations.nextMemberNumber} - 1`.mapWith(Number) });
    if (!row) {
      throw new Error('The gym of the request context does not exist.');
    }
    return row.taken;
  }

  async insert(tx: Transaction, member: NewMember): Promise<Member> {
    const [row] = await tx
      .insert(members)
      .values({ ...member, orgId: this.context.orgId })
      .returning(memberColumns);
    if (!row) {
      throw new Error('Inserting a member returned no row.');
    }
    return toMember(row);
  }

  async update(tx: Transaction, id: string, changes: UpdateMemberInput): Promise<Member> {
    return this.set(tx, id, changes);
  }

  async setStatus(tx: Transaction, id: string, status: MemberStatus): Promise<Member> {
    return this.set(tx, id, { status });
  }

  private async set(
    tx: Transaction,
    id: string,
    values: UpdateMemberInput | { status: MemberStatus },
  ): Promise<Member> {
    const [row] = await tx
      .update(members)
      .set(values)
      .where(this.byId(id))
      .returning(memberColumns);
    if (!row) {
      throw new Error('Updating a locked member changed no row.');
    }
    return toMember(row);
  }

  private matching(q: string): SQL | undefined {
    const pattern = containing(q);
    const digits = q.replace(/\D/g, '');
    const memberNumber = MEMBER_NUMBER_SEARCH.exec(q)?.[1];
    return or(
      ilike(members.name, pattern),
      ilike(users.email, pattern),
      PHONE_SEARCH.test(q) && digits.length >= MIN_PHONE_SEARCH_DIGITS
        ? sql`regexp_replace(${members.phone}, '[^0-9]', '', 'g') like ${containing(digits)}`
        : undefined,
      memberNumber ? eq(members.memberNumber, Number(memberNumber)) : undefined,
    );
  }

  private after(id: string): SQL {
    return sql`(${sortName()}, ${members.id}) > (
      select lower(previous.name), previous.id from ${members} as previous
      where previous.org_id = ${this.context.orgId} and previous.id = ${id}::uuid
    )`;
  }

  private byId(id: string): SQL | undefined {
    return and(eq(members.orgId, this.context.orgId), eq(members.id, id));
  }
}
