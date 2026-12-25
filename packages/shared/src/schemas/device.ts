import { z } from 'zod';
import { DEVICE_KINDS, LIMITS } from '../domain';
import { idSchema, instantSchema } from './primitives';

export const deviceKindSchema = z.enum(DEVICE_KINDS);

export const createDeviceSchema = z.strictObject({
  name: z.string().trim().min(1).max(LIMITS.deviceNameLength),
  kind: deviceKindSchema,
  pairThisBrowser: z.boolean().default(false),
});

export const deviceSchema = z.object({
  id: idSchema,
  name: z.string(),
  kind: deviceKindSchema,
  lastSeenAt: instantSchema.nullable(),
  revokedAt: instantSchema.nullable(),
  createdAt: instantSchema,
});

export const deviceListSchema = z.object({
  items: z.array(deviceSchema),
});

export const currentDeviceSchema = z.object({
  device: deviceSchema,
  gym: z.object({
    id: idSchema,
    name: z.string(),
    slug: z.string(),
  }),
});

export type CreateDeviceInput = z.infer<typeof createDeviceSchema>;
export type Device = z.infer<typeof deviceSchema>;
export type DeviceList = z.infer<typeof deviceListSchema>;
export type CurrentDevice = z.infer<typeof currentDeviceSchema>;
