import { plans, type Database, type Transaction } from '@gym/db';
import type { CreatePlanInput, Plan, UpdatePlanInput } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { RequestContext } from '../../context/request-context';
import { DATABASE } from '../../database/database.module';

const planColumns = {
  id: plans.id,
  name: plans.name,
  priceFeninga: plans.priceFeninga,
  type: plans.type,
  length: plans.length,
  validDays: plans.validDays,
  archivedAt: plans.archivedAt,
};

type PlanRow = { [Key in keyof typeof planColumns]: (typeof plans.$inferSelect)[Key] };

function toPlan(row: PlanRow): Plan {
  return { ...row, archivedAt: row.archivedAt?.toISOString() ?? null };
}

@Injectable()
export class PlansRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async list(includeArchived: boolean): Promise<Plan[]> {
    const inGym = eq(plans.orgId, this.context.orgId);
    const rows = await this.db
      .select(planColumns)
      .from(plans)
      .where(includeArchived ? inGym : and(inGym, isNull(plans.archivedAt)))
      .orderBy(asc(sql`lower(${plans.name})`), asc(plans.id));
    return rows.map(toPlan);
  }

  async find(id: string): Promise<Plan | null> {
    const [row] = await this.db.select(planColumns).from(plans).where(this.byId(id)).limit(1);
    return row ? toPlan(row) : null;
  }

  async findForUpdate(tx: Transaction, id: string): Promise<Plan | null> {
    const [row] = await tx
      .select(planColumns)
      .from(plans)
      .where(this.byId(id))
      .limit(1)
      .for('update');
    return row ? toPlan(row) : null;
  }

  async insert(tx: Transaction, input: CreatePlanInput): Promise<Plan> {
    const [row] = await tx
      .insert(plans)
      .values({ ...input, orgId: this.context.orgId })
      .returning(planColumns);
    if (!row) {
      throw new Error('Inserting a plan returned no row.');
    }
    return toPlan(row);
  }

  async update(tx: Transaction, id: string, changes: UpdatePlanInput): Promise<Plan> {
    return this.set(tx, id, changes);
  }

  async setArchived(tx: Transaction, id: string, archived: boolean): Promise<Plan> {
    return this.set(tx, id, { archivedAt: archived ? sql`now()` : null });
  }

  private async set(
    tx: Transaction,
    id: string,
    values: UpdatePlanInput | { archivedAt: SQL | null },
  ): Promise<Plan> {
    const [row] = await tx.update(plans).set(values).where(this.byId(id)).returning(planColumns);
    if (!row) {
      throw new Error('Updating a locked plan changed no row.');
    }
    return toPlan(row);
  }

  private byId(id: string): SQL | undefined {
    return and(eq(plans.orgId, this.context.orgId), eq(plans.id, id));
  }
}
