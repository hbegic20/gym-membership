import { randomUUID } from 'node:crypto';
import type { Member } from '@gym/shared';
import type { Page } from '@playwright/test';
import { api } from './session';

export function uniqueMemberName(): string {
  return `E2E Member ${randomUUID().slice(0, 8)}`;
}

export async function createMember(page: Page, name = uniqueMemberName()): Promise<Member> {
  return api<Member>(page, 'POST', '/api/v1/members', { name });
}
