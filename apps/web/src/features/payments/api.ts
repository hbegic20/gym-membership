import type { PaymentMethod, RecordedPayment } from '@gym/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { toApiError } from '@/lib/api/errors';
import { memberKey, membersKey } from '@/features/members/api';

export const PAYMENTS_PAGE_SIZE = 20;

export const activePlansKey = ['plans', 'active'] as const;

export function memberPaymentsKey(memberId: string) {
  return ['payments', { memberId }] as const;
}

export function useActivePlans() {
  return useQuery({
    queryKey: activePlansKey,
    queryFn: async ({ signal }) => {
      const { data, error, response } = await api.GET('/api/v1/plans', { signal });
      if (!data) {
        throw toApiError(error, response.status);
      }
      return data.items;
    },
  });
}

export function useMemberPayments(memberId: string) {
  return useInfiniteQuery({
    queryKey: memberPaymentsKey(memberId),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const { data, error, response } = await api.GET('/api/v1/payments', {
        params: {
          query: {
            memberId,
            limit: PAYMENTS_PAGE_SIZE,
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        },
        signal,
      });
      if (!data) {
        throw toApiError(error, response.status);
      }
      return data;
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

function useAfterPayment(memberId: string) {
  const queryClient = useQueryClient();
  return (result: RecordedPayment) => {
    queryClient.setQueryData(memberKey(memberId), result.member);
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: memberPaymentsKey(memberId) }),
      queryClient.invalidateQueries({ queryKey: membersKey }),
    ]);
  };
}

export interface RecordPaymentRequest {
  planId: string;
  amountFeninga: number;
  method: PaymentMethod;
  idempotencyKey: string;
}

export function useRecordPayment(memberId: string) {
  const afterPayment = useAfterPayment(memberId);
  return useMutation({
    mutationFn: async (request: RecordPaymentRequest): Promise<RecordedPayment> => {
      const { data, error, response } = await api.POST('/api/v1/payments', {
        body: { memberId, ...request },
      });
      if (!data) {
        throw toApiError(error, response.status);
      }
      return data;
    },
    onSuccess: afterPayment,
  });
}

export interface StornoRequest {
  paymentId: string;
  reason: string;
  idempotencyKey: string;
}

export function useStorno(memberId: string) {
  const afterPayment = useAfterPayment(memberId);
  return useMutation({
    mutationFn: async ({ paymentId, ...body }: StornoRequest): Promise<RecordedPayment> => {
      const { data, error, response } = await api.POST('/api/v1/payments/{id}/storno', {
        params: { path: { id: paymentId } },
        body,
      });
      if (!data) {
        throw toApiError(error, response.status);
      }
      return data;
    },
    onSuccess: afterPayment,
  });
}
