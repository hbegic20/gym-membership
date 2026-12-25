import { idSchema } from '@gym/shared';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { maySee } from '@/features/admin/sections';
import { requireArea } from '@/features/auth/session';
import { MemberDetail } from '@/features/members/member-detail';
import { serverApi } from '@/lib/api/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('memberDetail');
  return { title: t('title') };
}

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireArea('admin');
  if (!maySee('members', me.user.role)) {
    redirect('/admin');
  }
  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    notFound();
  }
  const api = await serverApi();
  const { data, response } = await api.GET('/api/v1/members/{id}', { params: { path: { id } } });
  if (response.status === 404) {
    notFound();
  }
  if (!data) {
    throw new Error(`Loading member ${id} failed with ${response.status}.`);
  }
  return <MemberDetail initialMember={data} />;
}
