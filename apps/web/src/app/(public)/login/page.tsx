import { Card } from '@gym/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { Monogram } from '@/features/account/monogram';
import { ROLE_HOME } from '@/features/auth/areas';
import { LoginForm } from '@/features/auth/login-form';
import { getMe } from '@/features/auth/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('login');
  return { title: t('title') };
}

export default async function LoginPage() {
  const me = await getMe();
  if (me) {
    redirect(ROLE_HOME[me.user.role]);
  }
  const t = await getTranslations();
  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg px-4 py-10">
      <div className="flex w-full max-w-md flex-col gap-6">
        <div className="flex items-center gap-3">
          <Monogram />
          <div className="flex flex-col">
            <span className="font-display text-heading text-ink">{t('brand.name')}</span>
            <span className="text-caption text-muted">{t('brand.tagline')}</span>
          </div>
        </div>
        <Card className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-title-2 text-ink">{t('login.title')}</h1>
            <p className="text-body text-muted">{t('login.subtitle')}</p>
          </div>
          <LoginForm />
        </Card>
      </div>
    </main>
  );
}
