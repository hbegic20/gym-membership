import { Card } from '@gym/ui';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

export default async function MemberNotFound() {
  const t = await getTranslations('memberDetail');
  return (
    <Card className="flex flex-col items-start gap-3">
      <h1 className="font-display text-title-2 text-ink">{t('notFound')}</h1>
      <p className="text-body text-muted">{t('notFoundHint')}</p>
      <Link
        href="/admin/members"
        className="inline-flex min-h-11 items-center gap-1 rounded-sm text-body-sm font-semibold text-accent hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        {t('back')}
      </Link>
    </Card>
  );
}
