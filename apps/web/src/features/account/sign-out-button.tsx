'use client';

import { Button } from '@gym/ui';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { signOut } from '@/features/auth/api';

export function SignOutButton() {
  const t = useTranslations('account');
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      variant="secondary"
      width="full"
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          await signOut();
          router.replace('/login');
          router.refresh();
        })
      }
    >
      {t('signOut')}
    </Button>
  );
}
