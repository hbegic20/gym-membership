import type { Database, Transaction } from '@gym/db';
import type { CreatePlanInput, Plan, PlanList, PlanListQuery, UpdatePlanInput } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { AuditLog } from '../../audit/audit-log';
import { DATABASE } from '../../database/database.module';
import { AppError } from '../../errors/app-error';
import { PlansRepository } from './plans.repository';

function planNotFound(): AppError {
  return new AppError('PLAN_NOT_FOUND', 404, 'This plan does not exist.');
}

function changedFields(plan: Plan, changes: UpdatePlanInput): UpdatePlanInput {
  return Object.fromEntries(
    Object.entries(changes).filter(([field, value]) => plan[field as keyof Plan] !== value),
  );
}

@Injectable()
export class PlansService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(PlansRepository) private readonly plans: PlansRepository,
    @Inject(AuditLog) private readonly audit: AuditLog,
  ) {}

  async list(query: PlanListQuery): Promise<PlanList> {
    return { items: await this.plans.list(query.includeArchived) };
  }

  async get(id: string): Promise<Plan> {
    const plan = await this.plans.find(id);
    if (!plan) {
      throw planNotFound();
    }
    return plan;
  }

  async create(input: CreatePlanInput): Promise<Plan> {
    return this.db.transaction(async (tx) => {
      const plan = await this.plans.insert(tx, input);
      await this.audit.record(tx, {
        action: 'create',
        entity: 'plan',
        entityId: plan.id,
        before: null,
        after: plan,
      });
      return plan;
    });
  }

  async update(id: string, changes: UpdatePlanInput): Promise<Plan> {
    return this.db.transaction(async (tx) => {
      const plan = await this.lock(tx, id);
      if (plan.archivedAt) {
        throw new AppError('PLAN_ARCHIVED', 409, 'Restore the plan before changing it.');
      }
      const changed = changedFields(plan, changes);
      if (Object.keys(changed).length === 0) {
        return plan;
      }
      const updated = await this.plans.update(tx, id, changed);
      await this.audit.record(tx, {
        action: 'update',
        entity: 'plan',
        entityId: id,
        before: plan,
        after: updated,
      });
      return updated;
    });
  }

  async archive(id: string): Promise<Plan> {
    return this.setArchived(id, true);
  }

  async restore(id: string): Promise<Plan> {
    return this.setArchived(id, false);
  }

  private async setArchived(id: string, archived: boolean): Promise<Plan> {
    return this.db.transaction(async (tx) => {
      const plan = await this.lock(tx, id);
      if ((plan.archivedAt !== null) === archived) {
        return plan;
      }
      const updated = await this.plans.setArchived(tx, id, archived);
      await this.audit.record(tx, {
        action: archived ? 'archive' : 'restore',
        entity: 'plan',
        entityId: id,
        before: plan,
        after: updated,
      });
      return updated;
    });
  }

  private async lock(tx: Transaction, id: string): Promise<Plan> {
    const plan = await this.plans.findForUpdate(tx, id);
    if (!plan) {
      throw planNotFound();
    }
    return plan;
  }
}
