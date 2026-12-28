import { useId, type ComponentProps } from 'react';
import { cn } from './cn';

const VARIANT_STYLES = {
  default: 'min-h-11 rounded-md border border-border-strong px-3 text-base',
  large: 'min-h-14 rounded-lg border-2 border-accent-line px-4 text-heading',
} as const;

export interface TextFieldProps extends Omit<ComponentProps<'input'>, 'id'> {
  label: string;
  variant?: keyof typeof VARIANT_STYLES;
  hint?: string | undefined;
  error?: string | undefined;
}

export function TextField({
  label,
  hint,
  error,
  variant = 'default',
  className,
  ...props
}: TextFieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-body-sm font-semibold text-text2">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        data-variant={variant}
        className={cn(
          'w-full bg-surface text-ink placeholder:text-muted2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:bg-subtle2',
          VARIANT_STYLES[variant],
          error && 'border-danger',
          className,
        )}
        {...props}
      />
      {hint ? (
        <p id={hintId} className="text-caption text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} aria-live="polite" className="text-caption text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
