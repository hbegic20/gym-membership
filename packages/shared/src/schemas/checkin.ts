import { z } from 'zod';
import {
  CHECKIN_METHODS,
  CHECKIN_REASONS,
  CHECKIN_RESULTS,
  LIMITS,
  OFFLINE_OUTCOMES,
  OFFLINE_SHOWN,
} from '../domain';
import { ERROR_CODES } from '../errors';
import { memberStatusSchema } from './member';
import { planTypeSchema } from './plan';
import {
  calendarDateSchema,
  idempotencyKeySchema,
  idSchema,
  instantSchema,
  pageQuerySchema,
} from './primitives';

export const checkinMethodSchema = z.enum(CHECKIN_METHODS);

export const checkinResultSchema = z.enum(CHECKIN_RESULTS);

export const checkinReasonSchema = z.enum(CHECKIN_REASONS);

const scannedCodeSchema = z.string().min(1).max(64);

export const scanCheckinSchema = z.strictObject({
  code: scannedCodeSchema,
  idempotencyKey: idempotencyKeySchema,
});

export const manualCheckinSchema = z.strictObject({
  memberId: idSchema,
  idempotencyKey: idempotencyKeySchema,
});

export const screenCheckinSchema = z.strictObject({
  screenToken: z.string().min(1).max(200),
  idempotencyKey: idempotencyKeySchema,
});

export const overrideCheckinSchema = z.strictObject({
  reason: z.string().trim().min(LIMITS.overrideReasonMin).max(LIMITS.overrideReasonMax),
  idempotencyKey: idempotencyKeySchema,
});

export const offlineShownSchema = z.enum(OFFLINE_SHOWN);

export const offlineOutcomeSchema = z.enum(OFFLINE_OUTCOMES);

export const syncCheckinItemSchema = z.strictObject({
  idempotencyKey: idempotencyKeySchema,
  scannedAt: instantSchema,
  code: scannedCodeSchema,
  shown: offlineShownSchema,
});

export const syncCheckinsSchema = z.strictObject({
  items: z.array(syncCheckinItemSchema).min(1).max(LIMITS.syncBatchMax),
});

export const checkinSchema = z.object({
  id: idSchema,
  memberId: idSchema,
  deviceId: idSchema.nullable(),
  staffId: idSchema.nullable(),
  method: checkinMethodSchema,
  result: checkinResultSchema,
  reason: checkinReasonSchema.nullable(),
  visitsLeftAfter: z.int().min(0).nullable(),
  overrideOf: idSchema.nullable(),
  offline: z.boolean(),
  at: instantSchema,
});

export const entryDecisionSchema = z.object({
  result: z.enum([...CHECKIN_RESULTS, 'repeat']),
  reason: checkinReasonSchema.nullable(),
  daysLeft: z.int().min(0).optional(),
  daysOverdue: z.int().min(0).optional(),
  graceDaysLeft: z.int().min(0).optional(),
  frozenUntil: calendarDateSchema.optional(),
  endsOn: calendarDateSchema.optional(),
});

export const entryMemberSchema = z.object({
  id: idSchema,
  memberNumber: z.int().min(1),
  name: z.string(),
  photoUrl: z.string().nullable(),
  status: memberStatusSchema,
});

export const entryMembershipSchema = z.object({
  planName: z.string(),
  planType: planTypeSchema,
  endsOn: calendarDateSchema,
  visitsLeft: z.int().min(0).nullable(),
});

export const entryResultSchema = z.object({
  decision: entryDecisionSchema,
  checkin: checkinSchema.nullable(),
  repeatOf: checkinSchema.nullable(),
  member: entryMemberSchema.nullable(),
  membership: entryMembershipSchema.nullable(),
});

export const checkinListQuerySchema = pageQuerySchema.extend({
  date: calendarDateSchema.optional(),
  memberId: idSchema.optional(),
  result: checkinResultSchema.optional(),
});

export const checkinListItemSchema = checkinSchema.extend({
  member: z.object({ name: z.string(), memberNumber: z.int().min(1) }),
});

export const checkinListSchema = z.object({
  items: z.array(checkinListItemSchema),
  nextCursor: z.string().nullable(),
});

export const screenCodeSchema = z.object({
  token: z.string(),
  url: z.string(),
  expiresAt: instantSchema,
});

const sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const offlineSnapshotEntrySchema = z.object({
  memberId: idSchema,
  memberNumber: z.int().min(1),
  name: z.string(),
  photoUrl: z.string().nullable(),
  codeHashes: z.array(sha256HexSchema),
  qrHandleHash: sha256HexSchema.nullable(),
  decision: entryDecisionSchema,
  membership: entryMembershipSchema.nullable(),
});

export const offlineSnapshotSchema = z.object({
  gymId: idSchema,
  generatedAt: instantSchema,
  validOn: calendarDateSchema,
  entries: z.array(offlineSnapshotEntrySchema),
});

export const offlineScanSchema = z.object({
  id: idSchema,
  deviceId: idSchema,
  idempotencyKey: idempotencyKeySchema,
  scannedAt: instantSchema,
  memberId: idSchema.nullable(),
  checkinId: idSchema.nullable(),
  shown: offlineShownSchema,
  outcome: offlineOutcomeSchema,
  reason: checkinReasonSchema.nullable(),
  mismatch: z.boolean(),
});

export const syncCheckinOutcomeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('synced'),
    outcome: offlineOutcomeSchema,
    reason: checkinReasonSchema.nullable(),
    mismatch: z.boolean(),
  }),
  z.object({ kind: z.literal('error'), code: z.enum(ERROR_CODES) }),
]);

export const syncCheckinsResultSchema = z.object({
  items: z.array(
    z.object({
      idempotencyKey: idempotencyKeySchema,
      outcome: syncCheckinOutcomeSchema,
    }),
  ),
});

export type ScanCheckinInput = z.infer<typeof scanCheckinSchema>;
export type ManualCheckinInput = z.infer<typeof manualCheckinSchema>;
export type ScreenCheckinInput = z.infer<typeof screenCheckinSchema>;
export type OverrideCheckinInput = z.infer<typeof overrideCheckinSchema>;
export type SyncCheckinItem = z.infer<typeof syncCheckinItemSchema>;
export type SyncCheckinsInput = z.infer<typeof syncCheckinsSchema>;
export type Checkin = z.infer<typeof checkinSchema>;
export type EntryDecision = z.infer<typeof entryDecisionSchema>;
export type EntryMember = z.infer<typeof entryMemberSchema>;
export type EntryMembership = z.infer<typeof entryMembershipSchema>;
export type EntryResult = z.infer<typeof entryResultSchema>;
export type CheckinListQuery = z.infer<typeof checkinListQuerySchema>;
export type CheckinListItem = z.infer<typeof checkinListItemSchema>;
export type CheckinList = z.infer<typeof checkinListSchema>;
export type ScreenCode = z.infer<typeof screenCodeSchema>;
export type OfflineSnapshotEntry = z.infer<typeof offlineSnapshotEntrySchema>;
export type OfflineSnapshot = z.infer<typeof offlineSnapshotSchema>;
export type SyncCheckinOutcome = z.infer<typeof syncCheckinOutcomeSchema>;
export type SyncCheckinsResult = z.infer<typeof syncCheckinsResultSchema>;
export type OfflineScan = z.infer<typeof offlineScanSchema>;
