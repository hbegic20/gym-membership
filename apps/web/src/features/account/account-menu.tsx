'use client';

import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

interface AccountMenuProps {
  name: string;
  menuLabel: string;
  children: ReactNode;
}

export function AccountMenu({ name, menuLabel, children }: AccountMenuProps) {
  const details = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = (returnFocus: boolean) => {
      const menu = details.current;
      if (!menu?.open) {
        return;
      }
      menu.open = false;
      if (returnFocus) {
        menu.querySelector('summary')?.focus();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close(true);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!details.current?.contains(event.target as Node)) {
        close(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  return (
    <details ref={details} className="group relative shrink-0">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md px-3 text-body-sm font-semibold text-text2 hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <span className="max-w-28 truncate sm:max-w-48">{name}</span>
        <span className="sr-only">{menuLabel}</span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 motion-safe:transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="absolute right-0 z-10 mt-2 flex w-80 flex-col gap-4 rounded-lg border border-border bg-surface p-4 shadow-overlay">
        {children}
      </div>
    </details>
  );
}
