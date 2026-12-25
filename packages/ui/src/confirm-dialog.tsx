'use client';

import { useRef, type FormEvent, type ReactNode } from 'react';
import { Button } from './button';
import { Dialog, DialogClose, DialogContent } from './dialog';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string | undefined;
  confirmLabel: string;
  cancelLabel: string;
  closeLabel: string;
  tone?: 'primary' | 'danger';
  loading?: boolean;
  onConfirm: () => void;
  onCloseAutoFocus?: ((event: Event) => void) | undefined;
  children?: ReactNode;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  closeLabel,
  tone = 'primary',
  loading = false,
  onConfirm,
  onCloseAutoFocus,
  children,
}: ConfirmDialogProps) {
  const form = useRef<HTMLFormElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!loading) {
      onConfirm();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={title}
        description={description}
        closeLabel={closeLabel}
        onCloseAutoFocus={onCloseAutoFocus}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const field = form.current?.querySelector<HTMLElement>('input, textarea, select');
          (field ?? cancel.current)?.focus();
        }}
      >
        <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {children}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <DialogClose asChild>
              <Button ref={cancel} variant="secondary">
                {cancelLabel}
              </Button>
            </DialogClose>
            <Button type="submit" variant={tone} loading={loading}>
              {confirmLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
