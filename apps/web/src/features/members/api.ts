import type { CreateMemberInput, Member, MemberStatus } from '@gym/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { toApiError } from '@/lib/api/errors';

export const MEMBERS_PAGE_SIZE = 50;

export interface MemberFilters {
  q?: string | undefined;
  status?: MemberStatus | undefined;
}

export const membersKey = ['members'] as const;

export function memberKey(id: string) {
  return ['member', id] as const;
}

export function useMember(id: string, initialData: Member) {
  return useQuery({
    queryKey: memberKey(id),
    initialData,
    queryFn: async ({ signal }) => {
      const { data, error, response } = await api.GET('/api/v1/members/{id}', {
        params: { path: { id } },
        signal,
      });
      if (!data) {
        throw toApiError(error, response.status);
      }
      return data;
    },
  });
}

export function useMembers(filters: MemberFilters) {
  return useInfiniteQuery({
    queryKey: [...membersKey, filters],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const query = {
        limit: MEMBERS_PAGE_SIZE,
        ...(filters.q ? { q: filters.q } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      };
      const { data, error, response } = await api.GET('/api/v1/members', {
        params: { query },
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

export function useCreateMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, phone }: CreateMemberInput): Promise<Member> => {
      const body = phone ? { name, phone } : { name };
      const { data, error, response } = await api.POST('/api/v1/members', { body });
      if (!data) {
        throw toApiError(error, response.status);
      }
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: membersKey }),
  });
}
