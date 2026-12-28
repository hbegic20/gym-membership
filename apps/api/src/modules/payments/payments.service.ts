import type { Database, Transaction } from '@gym/db';
import {
  addDays,
  daysBetween,
  FEW_VISITS_LEFT,
  idSchema,
  type Member,
  type Membership,
  type Payment,
  type PaymentList,
  type PaymentListQuery,
  type RecordedPayment,
  type RecordPaymentInput,
  type StornoPaymentInput,
} from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditLog } from '../../audit/audit-log';
import { RequestContext } from '../../context/request-context';
import { DATABASE } from '../../database/database.module';
import { AppError } from '../../errors/app-error';
import { decodeCursor, encodeCursor } from '../../validation/cursor';
import { memberStatusFrom } from '../checkins/checkins.service';
import { MembersRepository } from '../members/members.repository';
import {
  PaymentsRepository,
  type GymClock,
  type SalePlan,
  type StoredPayment,
} from './payments.repository';

const paymentCursorSchema = z.strictObject({ afterId: idSchema });

type MembershipPeriod = { endsOn: string; visitsLeft: number | null };

function keyReused(): AppError {
  return new AppError(
    'IDEMPOTENCY_KEY_REUSED',
    409,
    'This idempotency key was already used for another request.',
  );
}

function withoutDay({ takenOn: _takenOn, ...payment }: StoredPayment): Payment {
  return payment;
}

function periodOf(plan: SalePlan, startsOn: string): MembershipPeriod {
  if (plan.type === 'days') {
    return { endsOn: addDays(startsOn, plan.length - 1), visitsLeft: null };
  }
  if (plan.validDays === null) {
    throw new Error(`Visits plan ${plan.id} has no validDays.`);
  }
  return { endsOn: addDays(startsOn, plan.validDays - 1), visitsLeft: plan.length };
}

function runsLow(membership: Membership, today: string): boolean {
  return (
    membership.startsOn <= today &&
    membership.visitsLeft !== null &&
    membership.visitsLeft <= FEW_VISITS_LEFT
  );
}

function continuesFrom(latest: Membership | null, clock: GymClock): latest is Membership {
  return (
    latest !== null &&
    !runsLow(latest, clock.today) &&
    daysBetween(latest.endsOn, clock.today) <= clock.graceDays
  );
}

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(PaymentsRepository) private readonly payments: PaymentsRepository,
    @Inject(MembersRepository) private readonly members: MembersRepository,
    @Inject(AuditLog) private readonly audit: AuditLog,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async list({ cursor, ...filters }: PaymentListQuery): Promise<PaymentList> {
    const afterId = cursor ? decodeCursor(cursor, paymentCursorSchema).afterId : undefined;
    const page = await this.payments.list({ ...filters, afterId });
    return {
      items: page.items,
      nextCursor: page.nextAfterId ? encodeCursor({ afterId: page.nextAfterId }) : null,
    };
  }

  async record(input: RecordPaymentInput): Promise<RecordedPayment> {
    return this.db.transaction(async (tx) => {
      const member = await this.lockMember(tx, input.memberId);
      const earlier = await this.payments.findByIdempotencyKey(tx, input.idempotencyKey);
      if (earlier) {
        return this.replay(
          tx,
          earlier,
          (membership) =>
            earlier.stornoOf === null &&
            earlier.memberId === input.memberId &&
            earlier.amountFeninga === input.amountFeninga &&
            earlier.method === input.method &&
            membership.planId === input.planId,
        );
      }
      const plan = await this.planForSale(tx, input);
      const clock = await this.payments.clock(tx);
      const latest = await this.payments.latestMembership(tx, member.id);
      const continues = continuesFrom(latest, clock);
      const startsOn = continues ? addDays(latest.endsOn, 1) : clock.today;
      const membership = await this.payments.insertMembership(tx, {
        memberId: member.id,
        planId: plan.id,
        startsOn,
        ...periodOf(plan, startsOn),
      });
      await this.payments.recordHistory(tx, membership, continues ? 'renewed' : 'created');
      const payment = withoutDay(
        await this.payments.insertPayment(tx, {
          memberId: member.id,
          membershipId: membership.id,
          amountFeninga: input.amountFeninga,
          method: input.method,
          idempotencyKey: input.idempotencyKey,
        }),
      );
      await this.audit.record(tx, {
        action: 'create',
        entity: 'payment',
        entityId: payment.id,
        before: null,
        after: payment,
      });
      await this.audit.record(tx, {
        action: 'create',
        entity: 'membership',
        entityId: membership.id,
        before: null,
        after: membership,
      });
      return { payment, membership, member: await this.refreshStatus(tx, member, clock) };
    });
  }

  async storno(paymentId: string, input: StornoPaymentInput): Promise<RecordedPayment> {
    return this.db.transaction(async (tx) => {
      const stored = await this.payments.find(tx, paymentId);
      if (!stored) {
        throw new AppError('PAYMENT_NOT_FOUND', 404, 'This payment does not exist.');
      }
      const member = await this.lockMember(tx, stored.memberId);
      const earlier = await this.payments.findByIdempotencyKey(tx, input.idempotencyKey);
      if (earlier) {
        return this.replay(
          tx,
          earlier,
          () => earlier.stornoOf === stored.id && earlier.stornoReason === input.reason,
        );
      }
      if (stored.stornoOf !== null) {
        throw new AppError('INVALID_STORNO', 422, 'A storno cannot be stornoed.');
      }
      const clock = await this.payments.clock(tx);
      this.assertMayStorno(stored, clock);
      if (await this.payments.findStornoOf(tx, stored.id)) {
        throw new AppError('PAYMENT_ALREADY_STORNOED', 409, 'This payment already has a storno.');
      }
      const latest = await this.payments.latestMembership(tx, member.id);
      if (!latest || latest.id !== stored.membershipId) {
        throw new AppError(
          'STORNO_NOT_LATEST',
          409,
          'Storno the later payments of this member first.',
        );
      }
      const original = withoutDay(stored);
      const storno = withoutDay(
        await this.payments.insertPayment(tx, {
          memberId: member.id,
          membershipId: latest.id,
          amountFeninga: -original.amountFeninga,
          method: original.method,
          idempotencyKey: input.idempotencyKey,
          stornoOf: original.id,
          stornoReason: input.reason,
        }),
      );
      const cancelled = await this.payments.cancelMembership(tx, latest.id);
      await this.payments.recordHistory(tx, cancelled, 'cancelled');
      await this.audit.record(tx, {
        action: 'storno',
        entity: 'payment',
        entityId: original.id,
        before: original,
        after: storno,
      });
      await this.audit.record(tx, {
        action: 'cancel',
        entity: 'membership',
        entityId: latest.id,
        before: latest,
        after: cancelled,
      });
      return {
        payment: storno,
        membership: cancelled,
        member: await this.refreshStatus(tx, member, clock),
      };
    });
  }

  private assertMayStorno(payment: StoredPayment, clock: GymClock): void {
    if (this.context.role === 'owner') {
      return;
    }
    if (payment.takenBy !== this.context.userId || payment.takenOn !== clock.today) {
      throw new AppError(
        'STORNO_NOT_ALLOWED',
        403,
        'Only the owner can storno payments of other staff or earlier days.',
      );
    }
  }

  private async lockMember(tx: Transaction, id: string): Promise<Member> {
    const member = await this.members.findForUpdate(tx, id);
    if (!member) {
      throw new AppError('MEMBER_NOT_FOUND', 404, 'This member does not exist.');
    }
    return member;
  }

  private async planForSale(tx: Transaction, input: RecordPaymentInput): Promise<SalePlan> {
    const plan = await this.payments.planForSale(tx, input.planId);
    if (!plan) {
      throw new AppError('PLAN_NOT_FOUND', 404, 'This plan does not exist.');
    }
    if (plan.archivedAt) {
      throw new AppError('PLAN_ARCHIVED', 409, 'This plan is archived and cannot be sold.');
    }
    if (plan.priceFeninga !== input.amountFeninga) {
      throw new AppError('PAYMENT_AMOUNT_MISMATCH', 409, 'The amount is not the plan price.', {
        priceFeninga: plan.priceFeninga,
      });
    }
    return plan;
  }

  private async replay(
    tx: Transaction,
    earlier: StoredPayment,
    isSameRequest: (membership: Membership) => boolean,
  ): Promise<RecordedPayment> {
    const membership = earlier.membershipId
      ? await this.payments.findMembership(tx, earlier.membershipId)
      : null;
    if (!membership || !isSameRequest(membership)) {
      throw keyReused();
    }
    const member = await this.lockMember(tx, earlier.memberId);
    return { payment: withoutDay(earlier), membership, member };
  }

  private async refreshStatus(tx: Transaction, member: Member, clock: GymClock): Promise<Member> {
    const status = memberStatusFrom({
      at: clock.now,
      today: clock.today,
      graceDays: clock.graceDays,
      memberships: await this.payments.memberships(tx, member.id),
    });
    if (status === member.status) {
      return this.lockMember(tx, member.id);
    }
    const updated = await this.members.setStatus(tx, member.id, status);
    await this.audit.record(tx, {
      action: 'update',
      entity: 'member',
      entityId: member.id,
      before: member,
      after: updated,
    });
    return updated;
  }
}
