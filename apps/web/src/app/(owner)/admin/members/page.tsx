import { memberStatusSchema } from '@gym/shared';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { maySee } from '@/features/admin/sections';
import { requireArea } from '@/features/auth/session';
import { MembersScreen } from '@/features/members/members-screen';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('members');
  return { title: t('title') };
}

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function MembersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireArea('admin');
  if (!maySee('members', me.user.role)) {
    redirect('/admin');
  }
  const params = await searchParams;
  const status = memberStatusSchema.safeParse(firstValue(params.status));
  return (
    <MembersScreen
      initialQuery={firstValue(params.q) ?? ''}
      initialStatus={status.success ? status.data : undefined}
    />
  );
}
