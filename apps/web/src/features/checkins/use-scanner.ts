import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';

interface ScannerOptions {
  onScan: (code: string) => Promise<void>;
  paused: boolean;
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

function isTypedCharacter(event: globalThis.KeyboardEvent): boolean {
  return event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
}

export function useScanner({ onScan, paused }: ScannerOptions) {
  const input = useRef<HTMLInputElement>(null);
  const queue = useRef<string[]>([]);
  const draining = useRef(false);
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

  useEffect(() => {
    if (paused) {
      return;
    }
    input.current?.focus();
    const pullIntoField = (event: globalThis.KeyboardEvent) => {
      if (event.target === input.current || isEditable(event.target)) {
        return;
      }
      if (isTypedCharacter(event)) {
        event.preventDefault();
        setValue((typed) => typed + event.key);
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', pullIntoField);
    return () => window.removeEventListener('keydown', pullIntoField);
  }, [paused]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') {
      return;
    }
    event.preventDefault();
    const code = event.currentTarget.value.trim();
    setValue('');
    if (code) {
      queue.current.push(code);
      void drain();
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
