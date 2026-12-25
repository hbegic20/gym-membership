'use client';

import { cn } from '@gym/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

export function isCurrentPath(pathname: string, href: string, exact: boolean): boolean {
  return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

interface NavLinkProps {
  href: string;
  exact?: boolean;
  children: ReactNode;
}

export function NavLink({ href, exact = false, children }: NavLinkProps) {
  const current = isCurrentPath(usePathname(), href, exact);
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className={cn(
        'flex min-h-11 items-center rounded-sm px-3 text-body-sm font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        current ? 'bg-accent-soft text-accent' : 'text-text2 hover:bg-subtle',
      )}
    >
      {children}
    </Link>
  );
}
