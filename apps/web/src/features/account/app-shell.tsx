import type { Me } from '@gym/shared';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { AccountMenu } from './account-menu';
import { LanguageSwitch } from './language-switch';
import { Monogram } from './monogram';
import { SignOutButton } from './sign-out-button';
import { ThemeSwitch } from './theme-switch';

export async function AppShell({ me, children }: { me: Me; children: ReactNode }) {
  const t = await getTranslations('account');
  return (
    <div className="min-h-dvh bg-bg">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Monogram />
            <span className="truncate text-heading text-ink">{me.gym.name}</span>
          </div>
          <AccountMenu name={me.user.name} menuLabel={t('menu')}>
            <p className="truncate text-caption text-muted">{me.user.email}</p>
            <LanguageSwitch />
            <ThemeSwitch />
            <SignOutButton />
          </AccountMenu>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-8">{children}</main>
    </div>
  );
}
