'use client';

import {
  formatDate,
  formatMemberNumber,
  type Member,
  type Payment,
  type RecordedPayment,
} from '@gym/shared';
import { Card, StatusBadge } from '@gym/ui';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronLeft } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PaymentHistory } from '@/features/payments/payment-history';
import { RecordPaymentDialog } from '@/features/payments/record-payment-dialog';
import { StornoDialog } from '@/features/payments/storno-dialog';
import { useMember } from './api';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-md bg-subtle2 px-3 py-2">
      <dt className="text-label text-muted uppercase">{label}</dt>
      <dd className="text-body-sm font-semibold text-ink">{children}</dd>
    </div>
  );
}

export function MemberDetail({ initialMember }: { initialMember: Member }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data: member } = useMember(initialMember.id, initialMember);
  const [notice, setNotice] = useState<string | null>(null);
  const [reversing, setReversing] = useState<Payment | null>(null);
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const historyHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const target = returnFocusTo.current;
    if (reversing || !target) {
      return;
    }
    returnFocusTo.current = null;
    const timer = setTimeout(() => target.focus(), 0);
    return () => clearTimeout(timer);
  }, [reversing]);

  const onRecorded = ({ membership }: RecordedPayment) =>
    setNotice(t('payments.recorded', { date: formatDate(membership.endsOn, locale) }));

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/admin/members"
        className="inline-flex min-h-11 items-center gap-1 self-start rounded-sm text-body-sm font-semibold text-accent hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        {t('memberDetail.back')}
      </Link>
      <Card className="flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="font-display text-title-1 break-words text-ink">{member.name}</h1>
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-code text-text2">
                {formatMemberNumber(member.memberNumber)}
              </span>
              <StatusBadge status={member.status} label={t(`statuses.${member.status}`)} />
            </div>
          </div>
          <RecordPaymentDialog member={member} onRecorded={onRecorded} />
        </div>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Fact label={t('memberDetail.paidUntil')}>
            {member.paidUntil ? formatDate(member.paidUntil, locale) : t('memberDetail.neverPaid')}
          </Fact>
          <Fact label={t('memberDetail.phone')}>{member.phone ?? t('memberDetail.noPhone')}</Fact>
        </dl>
      </Card>
      <p role="status" className="text-body-sm text-ok empty:hidden">
        {notice}
      </p>
      <PaymentHistory
        memberId={member.id}
        headingRef={historyHeading}
        onReverse={(payment, trigger) => {
          setNotice(null);
          returnFocusTo.current = trigger;
          setReversing(payment);
        }}
      />
      {reversing ? (
        <StornoDialog
          memberId={member.id}
          payment={reversing}
          onClose={() => setReversing(null)}
          onReversed={() => {
            returnFocusTo.current = historyHeading.current;
            setReversing(null);
            setNotice(t('storno.done'));
          }}
        />
      ) : null}
    </div>
  );
}
