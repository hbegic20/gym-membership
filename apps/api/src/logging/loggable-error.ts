export interface LoggableError {
  name: string;
  message?: string;
  sqlState?: string;
  constraint?: string;
  table?: string;
  column?: string;
  stack?: string;
}

function isQueryError(error: object): boolean {
  return 'params' in error || 'query' in error;
}

function stackFramesOnly(stack: string): string {
  return stack
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .join('\n');
}

export function toLoggableError(error: unknown): LoggableError {
  if (!(error instanceof Error)) {
    return { name: typeof error };
  }
  const cause = (error.cause ?? {}) as {
    code?: unknown;
    constraint?: unknown;
    table?: unknown;
    column?: unknown;
  };
  const source = { ...(error as object), ...cause } as typeof cause;
  const fromDatabase = typeof source.code === 'string' && /^[0-9A-Z]{5}$/.test(source.code);
  const hideMessage = fromDatabase || isQueryError(error);

  return {
    name: error.name,
    ...(hideMessage ? {} : { message: error.message }),
    ...(fromDatabase ? { sqlState: source.code as string } : {}),
    ...(typeof source.constraint === 'string' ? { constraint: source.constraint } : {}),
    ...(typeof source.table === 'string' ? { table: source.table } : {}),
    ...(typeof source.column === 'string' ? { column: source.column } : {}),
    ...(typeof error.stack === 'string' ? { stack: stackFramesOnly(error.stack) } : {}),
  };
}
