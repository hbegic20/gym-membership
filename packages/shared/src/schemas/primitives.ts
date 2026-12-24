import { z } from 'zod';
import { isCalendarDate } from '../calendar';
import { LIMITS } from '../domain';
import { LOCALES } from '../locale';

export const idSchema = z.uuid();

export const localeSchema = z.enum(LOCALES);

export const feningaSchema = z.int();

export const priceFeningaSchema = z.int().min(0).max(LIMITS.maxPriceFeninga);

export const positiveFeningaSchema = z.int().min(1).max(LIMITS.maxPriceFeninga);

export const calendarDateSchema = z
  .string()
  .refine(isCalendarDate, { message: 'Expected a calendar date like 2026-12-24' });

export const instantSchema = z.iso.datetime({ offset: true });

export const personNameSchema = z.string().trim().min(1).max(LIMITS.nameLength);

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const phoneSchema = z
  .string()
  .trim()
  .max(LIMITS.phoneLength)
  .regex(/^\+?[0-9 ()/-]+$/, { message: 'Expected digits, spaces, +, -, / or brackets' })
  .refine((phone) => /^\d{6,15}$/.test(phone.replace(/\D/g, '')), {
    message: 'Expected 6 to 15 digits',
  });

export const idempotencyKeySchema = z.string().min(8).max(128);

export const searchTextSchema = z.string().trim().min(1).max(LIMITS.searchLength);

export const pageQuerySchema = z.strictObject({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(LIMITS.pageSizeMax).default(LIMITS.pageSizeDefault),
});
