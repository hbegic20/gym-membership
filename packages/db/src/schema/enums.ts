import {
  CHECKIN_METHODS,
  CHECKIN_REASONS,
  CHECKIN_RESULTS,
  CREDENTIAL_TYPES,
  DEVICE_KINDS,
  LOCALES,
  MEMBER_STATUSES,
  OFFLINE_OUTCOMES,
  OFFLINE_SHOWN,
  PAYMENT_METHODS,
  PLAN_TYPES,
  USER_ROLES,
} from '@gym/shared';
import { pgEnum } from 'drizzle-orm/pg-core';

export const localeEnum = pgEnum('locale', LOCALES);

export const userRoleEnum = pgEnum('user_role', USER_ROLES);

export const memberStatusEnum = pgEnum('member_status', MEMBER_STATUSES);

export const planTypeEnum = pgEnum('plan_type', PLAN_TYPES);

export const paymentMethodEnum = pgEnum('payment_method', PAYMENT_METHODS);

export const membershipChangeEnum = pgEnum('membership_change', [
  'created',
  'renewed',
  'frozen',
  'unfrozen',
  'visit_used',
  'corrected',
  'cancelled',
]);

export const credentialTypeEnum = pgEnum('credential_type', CREDENTIAL_TYPES);

export const deviceKindEnum = pgEnum('device_kind', DEVICE_KINDS);

export const checkinMethodEnum = pgEnum('checkin_method', CHECKIN_METHODS);

export const checkinResultEnum = pgEnum('checkin_result', CHECKIN_RESULTS);

export const checkinReasonEnum = pgEnum('checkin_reason', CHECKIN_REASONS);

export const offlineShownEnum = pgEnum('offline_shown', OFFLINE_SHOWN);

export const offlineOutcomeEnum = pgEnum('offline_outcome', OFFLINE_OUTCOMES);
