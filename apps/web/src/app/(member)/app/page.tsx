import { Card } from '@gym/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireArea } from '@/features/auth/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('member');
  return { title: t('title') };
}

export default async function MemberHome() {
  const me = await requireArea('app');
  const t = await getTranslations('member');
  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-title-2 text-ink">
        {t('greeting', { name: me.user.name })}
      </h1>
      <Card>
        <p className="text-body text-muted">{t('comingSoon')}</p>
      </Card>
    </div>
  );
}
