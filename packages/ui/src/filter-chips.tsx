import { cn } from './cn';

export interface FilterChipOption<Value extends string> {
  value: Value;
  label: string;
}

export interface FilterChipsProps<Value extends string> {
  label: string;
  options: readonly FilterChipOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  className?: string | undefined;
}

export function FilterChips<Value extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: FilterChipsProps<Value>) {
  return (
    <div role="group" aria-label={label} className={cn('flex flex-wrap gap-2', className)}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-h-11 rounded-pill border px-4 text-body-sm font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
              selected
                ? 'border-accent-line bg-accent-soft text-accent'
                : 'border-border-strong bg-surface text-text2 hover:bg-subtle',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
