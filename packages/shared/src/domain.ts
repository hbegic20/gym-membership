export const USER_ROLES = ['owner', 'reception', 'trainer', 'member'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const STAFF_ROLES = ['owner', 'reception', 'trainer'] as const satisfies readonly UserRole[];
export type StaffRole = (typeof STAFF_ROLES)[number];

export const MEMBER_STATUSES = ['pending', 'active', 'expiring', 'unpaid', 'frozen'] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export const PLAN_TYPES = ['days', 'visits'] as const;
export type PlanType = (typeof PLAN_TYPES)[number];

export const PAYMENT_METHODS = ['cash', 'card'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const CREDENTIAL_TYPES = ['qr', 'card', 'tag'] as const;
export type CredentialType = (typeof CREDENTIAL_TYPES)[number];

export const DEVICE_KINDS = ['reception_pc', 'entrance_screen', 'tablet'] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

export const CHECKIN_METHODS = ['qr', 'card', 'tag', 'screen', 'manual'] as const;
export type CheckinMethod = (typeof CHECKIN_METHODS)[number];

export const CHECKIN_RESULTS = ['ok', 'warn', 'denied'] as const;
export type CheckinResult = (typeof CHECKIN_RESULTS)[number];

export const CHECKIN_REASONS = [
  'active',
  'expiring_soon',
  'in_grace_period',
  'few_visits_left',
  'member_pending',
  'membership_frozen',
  'membership_expired',
  'no_visits_left',
  'code_blocked',
  'code_expired',
  'staff_override',
] as const;
export type CheckinReason = (typeof CHECKIN_REASONS)[number];

export const EXPIRING_WITHIN_DAYS = 7;

export const REPEAT_WINDOW_SECONDS = 120;

export const FEW_VISITS_LEFT = 2;

export const OFFLINE_MAX_AGE_HOURS = 7 * 24;

export const OFFLINE_FUTURE_TOLERANCE_MINUTES = 5;

export const OFFLINE_SHOWN = ['ok', 'warn', 'denied', 'unknown'] as const;
export type OfflineShown = (typeof OFFLINE_SHOWN)[number];

export const OFFLINE_OUTCOMES = ['ok', 'warn', 'denied', 'repeat', 'unknown'] as const;
export type OfflineOutcome = (typeof OFFLINE_OUTCOMES)[number];

export const LIMITS = {
  nameLength: 120,
  planNameLength: 80,
  phoneLength: 32,
  searchLength: 100,
  stornoReasonMin: 3,
  stornoReasonMax: 500,
  maxPriceFeninga: 10_000_000,
  maxPlanDays: 366,
  maxPlanVisits: 100,
  maxVisitValidDays: 366,
  pageSizeDefault: 50,
  pageSizeMax: 100,
  overrideReasonMin: 3,
  overrideReasonMax: 500,
  blockReasonMin: 3,
  blockReasonMax: 500,
  staticCodeMin: 4,
  staticCodeMax: 32,
  syncBatchMax: 200,
  deviceNameLength: 60,
} as const;
