import { useTranslations } from 'next-intl';

export function Monogram() {
  const t = useTranslations('brand');
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-accent font-display text-heading text-surface"
    >
      {t('monogram')}
    </span>
  );
}
