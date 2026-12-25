import { Card } from '@gym/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reception');
  return { title: t('title') };
}

export default async function ReceptionHome() {
  const t = await getTranslations('reception');
  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-title-1 text-ink">{t('title')}</h1>
      <Card>
        <p className="text-body text-muted">{t('comingSoon')}</p>
      </Card>
    </div>
  );
}
