import { credentials, members, type Database, type Transaction } from '@gym/db';
import type { Credential, CredentialType, IssueCredentialInput } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { RequestContext } from '../../context/request-context';
import { DATABASE } from '../../database/database.module';
import { violatesConstraint } from '../../errors/database-errors';

const QR_HANDLE_TAKEN = 'credentials_org_id_qr_handle_unique';

const credentialColumns = {
  id: credentials.id,
  memberId: credentials.memberId,
  type: credentials.type,
  code: credentials.code,
  blockedAt: credentials.blockedAt,
  blockReason: credentials.blockReason,
  createdAt: credentials.createdAt,
};

type CredentialRow = {
  [Key in keyof typeof credentialColumns]: (typeof credentials.$inferSelect)[Key];
};

export interface NewQr {
  id: string;
  memberId: string;
  handle: string;
  qrSecret: string;
}

export interface StoredQr {
  credential: Credential;
  handle: string;
  qrSecret: string;
}

function toCredential(row: CredentialRow): Credential {
  return {
    ...row,
    blockedAt: row.blockedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class CredentialsRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async memberExists(memberId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: members.id })
      .from(members)
      .where(this.memberById(memberId))
      .limit(1);
    return row !== undefined;
  }

  async memberForUpdate(tx: Transaction, memberId: string): Promise<string | null> {
    return this.lockMember(tx, this.memberById(memberId));
  }

  async memberOfSignedInUserForUpdate(tx: Transaction): Promise<string | null> {
    const userId = this.context.userId;
    if (!userId) {
      throw new Error('Reading my QR needs a signed-in member in the request context.');
    }
    return this.lockMember(
      tx,
      and(eq(members.orgId, this.context.orgId), eq(members.userId, userId)),
    );
  }

  async list(memberId: string): Promise<Credential[]> {
    const rows = await this.db
      .select(credentialColumns)
      .from(credentials)
      .where(this.ofMember(memberId))
      .orderBy(
        asc(sql`${credentials.blockedAt} is not null`),
        desc(credentials.createdAt),
        desc(credentials.id),
      );
    return rows.map(toCredential);
  }

  async memberIdOf(tx: Transaction, id: string): Promise<string | null> {
    const [row] = await tx
      .select({ memberId: credentials.memberId })
      .from(credentials)
      .where(this.byId(id))
      .limit(1);
    return row?.memberId ?? null;
  }

  async findForUpdate(tx: Transaction, id: string): Promise<Credential | null> {
    const [row] = await tx
      .select(credentialColumns)
      .from(credentials)
      .where(this.byId(id))
      .limit(1)
      .for('update');
    return row ? toCredential(row) : null;
  }

  async activeOfType(
    tx: Transaction,
    memberId: string,
    type: CredentialType,
  ): Promise<Credential | null> {
    const [row] = await tx
      .select(credentialColumns)
      .from(credentials)
      .where(
        and(this.ofMember(memberId), eq(credentials.type, type), isNull(credentials.blockedAt)),
      )
      .limit(1);
    return row ? toCredential(row) : null;
  }

  async activeQr(tx: Transaction, memberId: string): Promise<StoredQr | null> {
    const [row] = await tx
      .select({
        ...credentialColumns,
        handle: credentials.qrHandle,
        qrSecret: credentials.qrSecret,
      })
      .from(credentials)
      .where(
        and(this.ofMember(memberId), eq(credentials.type, 'qr'), isNull(credentials.blockedAt)),
      )
      .limit(1)
      .for('update');
    if (!row) {
      return null;
    }
    const { handle, qrSecret, ...credential } = row;
    if (!handle || !qrSecret) {
      throw new Error('An active QR credential has no handle or secret.');
    }
    return { credential: toCredential(credential), handle, qrSecret };
  }

  async hasAnyQr(tx: Transaction, memberId: string): Promise<boolean> {
    const [row] = await tx
      .select({ id: credentials.id })
      .from(credentials)
      .where(and(this.ofMember(memberId), eq(credentials.type, 'qr')))
      .limit(1);
    return row !== undefined;
  }

  async insertStatic(
    tx: Transaction,
    memberId: string,
    input: IssueCredentialInput,
  ): Promise<Credential> {
    const [row] = await tx
      .insert(credentials)
      .values({ ...input, memberId, orgId: this.context.orgId, issuedBy: this.actorUserId() })
      .returning(credentialColumns);
    if (!row) {
      throw new Error('Inserting a credential returned no row.');
    }
    return toCredential(row);
  }

  async insertQr(tx: Transaction, qr: NewQr): Promise<Credential | null> {
    try {
      const [row] = await tx.transaction((savepoint) =>
        savepoint
          .insert(credentials)
          .values({
            id: qr.id,
            orgId: this.context.orgId,
            memberId: qr.memberId,
            type: 'qr',
            qrHandle: qr.handle,
            qrSecret: qr.qrSecret,
            issuedBy: this.actorUserId(),
          })
          .returning(credentialColumns),
      );
      if (!row) {
        throw new Error('Inserting a QR credential returned no row.');
      }
      return toCredential(row);
    } catch (error) {
      if (violatesConstraint(error, QR_HANDLE_TAKEN)) {
        return null;
      }
      throw error;
    }
  }

  async block(tx: Transaction, id: string, reason: string): Promise<Credential | null> {
    const [row] = await tx
      .update(credentials)
      .set({ blockedAt: sql`now()`, blockedBy: this.actorUserId(), blockReason: reason })
      .where(and(this.byId(id), isNull(credentials.blockedAt)))
      .returning(credentialColumns);
    return row ? toCredential(row) : null;
  }

  async now(tx: Transaction): Promise<string> {
    const result = await tx.execute<{ now: string }>(
      sql`select to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as now`,
    );
    const [row] = result.rows;
    if (!row) {
      throw new Error('The database clock returned no row.');
    }
    return row.now;
  }

  private async lockMember(tx: Transaction, where: SQL | undefined): Promise<string | null> {
    const [row] = await tx
      .select({ id: members.id })
      .from(members)
      .where(where)
      .limit(1)
      .for('update');
    return row?.id ?? null;
  }

  private actorUserId(): string {
    const userId = this.context.userId;
    if (!userId) {
      throw new Error('Changing a credential needs a signed-in user in the request context.');
    }
    return userId;
  }

  private memberById(memberId: string): SQL | undefined {
    return and(eq(members.orgId, this.context.orgId), eq(members.id, memberId));
  }

  private ofMember(memberId: string): SQL | undefined {
    return and(eq(credentials.orgId, this.context.orgId), eq(credentials.memberId, memberId));
  }

  private byId(id: string): SQL | undefined {
    return and(eq(credentials.orgId, this.context.orgId), eq(credentials.id, id));
  }
}
