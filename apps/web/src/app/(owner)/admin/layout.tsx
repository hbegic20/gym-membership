import type { ReactNode } from 'react';
import { AppShell } from '@/features/account/app-shell';
import { OwnerNav } from '@/features/admin/owner-nav';
import { requireArea } from '@/features/auth/session';

export default async function Layout({ children }: { children: ReactNode }) {
  const me = await requireArea('admin');
  return (
    <AppShell me={me} nav={<OwnerNav role={me.user.role} />}>
      {children}
    </AppShell>
  );
}
