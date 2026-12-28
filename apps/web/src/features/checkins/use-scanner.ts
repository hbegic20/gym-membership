import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';

const SCANNER_KEY_GAP_MS = 30;
const SCAN_MIN_LENGTH = 4;

interface ScannerOptions {
  onScan: (code: string) => Promise<void>;
  paused: boolean;
}

interface Burst {
  code: string;
  lastAt: number;
  target: EventTarget | null;
  valueBefore: string | null;
}

function isEditable(target: EventTarget | null): target is HTMLElement {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

function isCodeCharacter(event: globalThis.KeyboardEvent): boolean {
  return (
    event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey
  );
}

function isModifier(event: globalThis.KeyboardEvent): boolean {
  return ['Shift', 'CapsLock'].includes(event.key);
}

function restoreValue(target: EventTarget | null, value: string | null): void {
  if (!(target instanceof HTMLInputElement) || value === null) {
    return;
  }
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(target, value);
  target.dispatchEvent(new Event('input', { bubbles: true }));
}

export function useScanner({ onScan, paused }: ScannerOptions) {
  const input = useRef<HTMLInputElement>(null);
  const queue = useRef<string[]>([]);
  const draining = useRef(false);
  const burst = useRef<Burst | null>(null);
  const latestOnScan = useRef(onScan);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    latestOnScan.current = onScan;
  }, [onScan]);

  const drain = useCallback(async () => {
    if (draining.current) {
      return;
    }
    draining.current = true;
    setBusy(true);
    for (let code = queue.current.shift(); code !== undefined; code = queue.current.shift()) {
      await latestOnScan.current(code).catch(() => undefined);
    }
    draining.current = false;
    setBusy(false);
  }, []);

  const enqueue = useCallback(
    (code: string) => {
      queue.current.push(code);
      void drain();
    },
    [drain],
  );

  useEffect(() => {
    const catchScanElsewhere = (event: globalThis.KeyboardEvent) => {
      if (event.target === input.current || isModifier(event)) {
        return;
      }
      const previous = burst.current;
      const fast = previous !== null && event.timeStamp - previous.lastAt < SCANNER_KEY_GAP_MS;
      if (isCodeCharacter(event)) {
        if (event.target instanceof HTMLSelectElement) {
          event.preventDefault();
        }
        burst.current =
          fast && previous.target === event.target
            ? { ...previous, code: previous.code + event.key, lastAt: event.timeStamp }
            : {
                code: event.key,
                lastAt: event.timeStamp,
                target: event.target,
                valueBefore: event.target instanceof HTMLInputElement ? event.target.value : null,
              };
        return;
      }
      burst.current = null;
      if (event.key === 'Enter' && fast && previous.code.length >= SCAN_MIN_LENGTH) {
        event.preventDefault();
        event.stopPropagation();
        restoreValue(previous.target, previous.valueBefore);
        enqueue(previous.code);
      }
    };
    window.addEventListener('keydown', catchScanElsewhere, { capture: true });
    return () => window.removeEventListener('keydown', catchScanElsewhere, { capture: true });
  }, [enqueue]);

  useEffect(() => {
    if (paused) {
      return;
    }
    input.current?.focus();
    const pullIntoField = (event: globalThis.KeyboardEvent) => {
      if (event.target === input.current || isEditable(event.target)) {
        return;
      }
      if (isCodeCharacter(event)) {
        event.preventDefault();
        setValue((typed) => typed + event.key);
        input.current?.focus();
      }
    };
    const refocusAfterClick = () => {
      window.setTimeout(() => {
        if (document.activeElement === null || document.activeElement === document.body) {
          input.current?.focus();
        }
      }, 0);
    };
    window.addEventListener('keydown', pullIntoField);
    document.addEventListener('click', refocusAfterClick);
    return () => {
      window.removeEventListener('keydown', pullIntoField);
      document.removeEventListener('click', refocusAfterClick);
    };
  }, [paused]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') {
      return;
    }
    event.preventDefault();
    const code = event.currentTarget.value.trim();
    setValue('');
    if (code) {
      enqueue(code);
    }
  };

  const onBlur = () => {
    window.setTimeout(() => {
      const focused = document.activeElement;
      if (!paused && (focused === null || focused === document.body)) {
        input.current?.focus();
      }
    }, 0);
  };

  return {
    busy,
    inputProps: {
      ref: input,
      value,
      onChange: (event: ChangeEvent<HTMLInputElement>) => setValue(event.target.value),
      onKeyDown,
      onBlur,
      autoComplete: 'off',
      autoCorrect: 'off',
      spellCheck: false,
    },
  };
}
