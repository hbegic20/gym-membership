import { Writable } from 'node:stream';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { REDACTED_PATHS, requestIdMiddleware } from './logger';

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(String(chunk));
      done();
    },
  });
  const logger = pino({ redact: { paths: REDACTED_PATHS, censor: '[Redacted]' } }, stream);
  return { logger, output: () => lines.join('') };
}

describe('log redaction', () => {
  it('hides cookies, authorization, personal fields and secrets at any of three levels', () => {
    const { logger, output } = capture();

    logger.info({
      req: { headers: { cookie: 'session=abc123', authorization: 'Bearer token-xyz' } },
      body: { email: 'ana@example.com', emailCode: '123456', password: 'hunter2', name: 'Alex' },
      phone: '+387 61 123 456',
      member: { contact: { email: 'deep@example.com', phone: '061 999 888' } },
      device: { deviceToken: 'device-secret', qrSecret: 'qr-secret' },
      qr: { handle: '00000004242', qrHandle: '00000004343' },
      config: { qrSecretKey: 'qr-secret-key', authSecret: 'auth-secret' },
    });

    expect(output()).not.toMatch(
      /abc123|token-xyz|ana@example\.com|123456|hunter2|123 456|deep@example|999 888|device-secret|qr-secret|auth-secret|00000004242|00000004343/,
    );
    expect(output()).toContain('[Redacted]');
    expect(output()).toContain('Alex');
  });

  it('hides the cookies a response sets, such as the device token', () => {
    const { logger, output } = capture();

    logger.info({
      res: { headers: { 'set-cookie': ['__Host-gym_device=device-token-value; HttpOnly'] } },
    });

    expect(output()).not.toContain('device-token-value');
    expect(output()).toContain('[Redacted]');
  });

  it('keeps error codes, which are needed for debugging', () => {
    const { logger, output } = capture();

    logger.error({ error: { code: '23505', sqlState: '23505' } });

    expect(output()).toContain('"code":"23505"');
  });
});

describe('requestIdMiddleware', () => {
  type Middleware = ReturnType<typeof requestIdMiddleware>;

  function run(header: string | undefined, trustIncoming: boolean) {
    const request = {
      headers: header ? { 'x-request-id': header } : {},
    } as never as Parameters<Middleware>[0];
    const headers: Record<string, string> = {};
    const response = {
      setHeader: (name: string, value: string) => {
        headers[name] = value;
      },
    } as never as Parameters<Middleware>[1];
    requestIdMiddleware(trustIncoming)(request, response, () => undefined);
    return { id: request.id, header: headers['x-request-id'] };
  }

  it('keeps a well-formed incoming request id from a trusted proxy', () => {
    expect(run('trace-12345678', true)).toEqual({ id: 'trace-12345678', header: 'trace-12345678' });
  });

  it('ignores an incoming request id when no proxy is trusted', () => {
    expect(run('trace-12345678', false).id).not.toBe('trace-12345678');
  });

  it.each(['short', 'has spaces in it', 'x'.repeat(65), '<script>alert(1)</script>'])(
    'replaces the untrusted request id "%s" with a new one',
    (header) => {
      const { id, header: sent } = run(header, true);

      expect(id).not.toBe(header);
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      expect(sent).toBe(id);
    },
  );
});
