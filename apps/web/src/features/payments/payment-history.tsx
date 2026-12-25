'use client';

import { formatDate, formatMoney, formatTime, type PaymentListItem } from '@gym/shared';
import { Badge, Button, Card, cn } from '@gym/ui';
import { useLocale, useTranslations } from 'next-intl';
import type { Ref } from 'react';
import { errorMessageKey } from '@/lib/api/errors';
import { useMemberPayments } from './api';

export function reversiblePaymentId(payments: PaymentListItem[]): string | null {
  const reversed = new Set(payments.flatMap((payment) => payment.stornoOf ?? []));
  const newest = payments.find((payment) => payment.stornoOf === null && !reversed.has(payment.id));
  return newest?.id ?? null;
}

export function PaymentHistory({
  memberId,
  headingRef,
  onReverse,
}: {
  memberId: string;
  headingRef?: Ref<HTMLHeadingElement> | undefined;
  onReverse: (payment: PaymentListItem, trigger: HTMLButtonElement) => void;
}) {
  const t = useTranslations('payments');
  const tAll = useTranslations();
  const locale = useLocale();
  const payments = useMemberPayments(memberId);
  const rows = payments.data?.pages.flatMap((page) => page.items) ?? [];
  const reversed = new Set(rows.flatMap((payment) => payment.stornoOf ?? []));
  const reversibleId = reversiblePaymentId(rows);

  return (
    <Card className="flex flex-col gap-4" aria-busy={payments.isPending || undefined}>
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="self-start rounded-sm text-heading text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {t('history')}
      </h2>
      {payments.isPending ? (
        <div aria-hidden="true" className="h-24 rounded-md bg-subtle motion-safe:animate-pulse" />
      ) : payments.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-body-sm text-text2">
            {t('loadFailed')} {tAll(errorMessageKey(payments.error))}
          </p>
          <Button variant="secondary" onClick={() => payments.refetch()}>
            {t('retry')}
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="text-body-sm text-muted">{t('empty')}</p>
      ) : (
        <ul className="flex flex-col">
          {rows.map((payment) => {
            const isStorno = payment.stornoOf !== null;
            const wasReversed = reversed.has(payment.id);
            return (
              <li
                key={payment.id}
                className="flex flex-wrap items-center justify-between gap-3 border-t border-subtle py-3 first:border-t-0 first:pt-0"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span
                    className={cn(
                      'text-body-sm font-semibold',
                      isStorno ? 'text-danger' : 'text-ink',
                      wasReversed && 'text-muted line-through',
                    )}
                  >
                    {formatMoney(payment.amountFeninga, locale)}
                  </span>
                  <span className="text-caption text-muted">
                    {[
                      payment.planName,
                      formatDate(payment.createdAt, locale),
                      formatTime(payment.createdAt),
                      t(`methods.${payment.method}`),
                    ]
                      .filter((part) => part !== null)
                      .join(' · ')}
                  </span>
                  {isStorno && payment.stornoReason ? (
                    <span className="text-caption text-text2">
                      {t('reason', { reason: payment.stornoReason })}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  {isStorno ? <Badge tone="danger">{t('reversal')}</Badge> : null}
                  {wasReversed ? <Badge tone="neutral">{t('reversed')}</Badge> : null}
                  {payment.id === reversibleId ? (
                    <Button
                      variant="ghost"
                      onClick={(event) => onReverse(payment, event.currentTarget)}
                    >
                      {t('reverse')}
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {payments.hasNextPage ? (
        <Button
          variant="secondary"
          className="self-center"
          loading={payments.isFetchingNextPage}
          onClick={() => payments.fetchNextPage()}
        >
          {t('loadMore')}
        </Button>
      ) : null}
    </Card>
  );
}
