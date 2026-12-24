import { LOCALES } from '@gym/shared';
import { pgEnum } from 'drizzle-orm/pg-core';

export const localeEnum = pgEnum('locale', LOCALES);

export const userRoleEnum = pgEnum('user_role', ['owner', 'reception', 'trainer', 'member']);

export const memberStatusEnum = pgEnum('member_status', [
  'pending',
  'active',
  'expiring',
  'unpaid',
  'frozen',
]);

export const planTypeEnum = pgEnum('plan_type', ['days', 'visits']);

export const paymentMethodEnum = pgEnum('payment_method', ['cash', 'card']);

export const membershipChangeEnum = pgEnum('membership_change', [
  'created',
  'renewed',
  'frozen',
  'unfrozen',
  'visit_used',
  'corrected',
]);
