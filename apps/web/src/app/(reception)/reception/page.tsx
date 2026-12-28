import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireArea } from '@/features/auth/session';
import { ReceptionScreen } from '@/features/checkins/reception-screen';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reception');
  return { title: t('title') };
}

export default async function ReceptionHome() {
  const me = await requireArea('reception');
  const t = await getTranslations('reception');
  return (
    <>
      <h1 className="sr-only">{t('title')}</h1>
      <ReceptionScreen mayPair={me.user.role === 'owner'} />
    </>
  );
}
