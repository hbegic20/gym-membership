import type { MemberStatus } from '@gym/shared';
import { cn } from './cn';

const STATUS_STYLES: Record<MemberStatus, { badge: string; dot: string }> = {
  active: { badge: 'bg-ok-bg text-ok', dot: 'bg-ok-dot' },
  expiring: { badge: 'bg-warn-bg text-warn', dot: 'bg-warn-dot' },
  unpaid: { badge: 'bg-danger-bg text-danger', dot: 'bg-danger-dot' },
  frozen: { badge: 'bg-subtle text-text2', dot: 'bg-muted2' },
  pending: { badge: 'bg-accent-soft text-accent', dot: 'bg-accent' },
};

export interface StatusBadgeProps {
  status: MemberStatus;
  label: string;
  className?: string | undefined;
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const styles = STATUS_STYLES[status];
  return (
    <span
      data-status={status}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-caption font-semibold whitespace-nowrap',
        styles.badge,
        className,
      )}
    >
      <span aria-hidden="true" className={cn('size-2 rounded-pill', styles.dot)} />
      {label}
    </span>
  );
}
