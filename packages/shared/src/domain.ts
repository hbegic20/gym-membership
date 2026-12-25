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

export const EXPIRING_WITHIN_DAYS = 7;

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
} as const;
