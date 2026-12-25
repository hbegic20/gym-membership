import type { ReactNode } from 'react';
import { AppShell } from '@/features/account/app-shell';
import { requireArea } from '@/features/auth/session';

export default async function Layout({ children }: { children: ReactNode }) {
  const me = await requireArea('reception');
  return <AppShell me={me}>{children}</AppShell>;
}
