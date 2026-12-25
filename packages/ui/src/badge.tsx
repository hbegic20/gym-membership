import type { ReactNode } from 'react';
import { cn } from './cn';

const BADGE_TONES = {
  danger: 'bg-danger-bg text-danger',
  neutral: 'bg-subtle text-text2',
  accent: 'bg-accent-soft text-accent',
} as const;

export interface BadgeProps {
  tone: keyof typeof BADGE_TONES;
  children: ReactNode;
  className?: string | undefined;
}

export function Badge({ tone, children, className }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-pill px-2.5 py-0.5 text-caption font-semibold whitespace-nowrap',
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
