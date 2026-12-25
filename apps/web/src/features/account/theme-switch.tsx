'use client';

import { cn } from '@gym/ui';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useEffect, useId, useState } from 'react';

const THEMES = ['system', 'light', 'dark'] as const;

export function ThemeSwitch() {
  const t = useTranslations('account');
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const labelId = useId();

  useEffect(() => setMounted(true), []);
  const current = mounted ? theme : undefined;

  return (
    <div className="flex flex-col gap-1">
      <span id={labelId} className="text-body-sm font-semibold text-text2">
        {t('theme')}
      </span>
      <div role="group" aria-labelledby={labelId} className="flex gap-1 rounded-md bg-subtle p-1">
        {THEMES.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={current === option}
            onClick={() => setTheme(option)}
            className={cn(
              'min-h-11 flex-1 rounded-sm px-2 text-body-sm font-semibold whitespace-nowrap text-text2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
              current === option && 'bg-accent-soft text-accent ring-1 ring-accent-line',
            )}
          >
            {t(`themes.${option}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
