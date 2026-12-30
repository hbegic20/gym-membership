import { calendarToday, type CurrentDevice, type Device, type EntryResult } from '@gym/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { toApiError } from '@/lib/api/errors';

export const currentDeviceKey = ['devices', 'current'] as const;

export const recentCheckinsKey = ['checkins', 'recent'] as const;

export const RECENT_LIMIT = 5;

const RECENT_REFRESH_MS = 30_000;

export function useCurrentDevice() {
  return useQuery({
    queryKey: currentDeviceKey,
    queryFn: async ({ signal }): Promise<CurrentDevice | null> => {
      const { data, error, response } = await api.GET('/api/v1/devices/current', { signal });
      if (response.status === 401) {
        return null;
      }
      if (!data) {
        throw toApiError(error, response.status);
      }
      return data;
    },
  });
}

export function usePairThisPc() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string): Promise<Device> => {
      const { data, error, response } = await api.POST('/api/v1/devices', {
        body: { name, kind: 'reception_pc' },
      });
      if (!data) {
        throw toApiError(error, response.status);
      }
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: currentDeviceKey }),
  });
}

export interface ScanRequest {
  code: string;
  idempotencyKey: string;
}

export async function scanCode(request: ScanRequest): Promise<EntryResult> {
  const { data, error, response } = await api.POST('/api/v1/checkins/scan', { body: request });
  if (!data) {
    throw toApiError(error, response.status);
  }
  return data;
}

export interface OverrideRequest {
  checkinId: string;
  reason: string;
  idempotencyKey: string;
}

export function useOverride() {
  return useMutation({
    mutationFn: async ({ checkinId, ...body }: OverrideRequest): Promise<EntryResult> => {
      const { data, error, response } = await api.POST('/api/v1/checkins/{id}/override', {
        params: { path: { id: checkinId } },
        body,
      });
      if (!data) {
        throw toApiError(error, response.status);
      }
      return data;
    },
  });
}

export function useRecentCheckins() {
  return useQuery({
    queryKey: recentCheckinsKey,
    refetchInterval: RECENT_REFRESH_MS,
    queryFn: async ({ signal }) => {
      const { data, error, response } = await api.GET('/api/v1/checkins', {
        params: { query: { date: calendarToday(), limit: RECENT_LIMIT } },
        signal,
      });
      if (!data) {
        throw toApiError(error, response.status);
      }
      return data.items;
    },
  });
}
