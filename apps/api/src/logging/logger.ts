import { newId } from '@gym/db';
import type { NextFunction, Request, Response } from 'express';
import type { Params } from 'nestjs-pino';
import type { AppConfig } from '../config/config';

export const REQUEST_ID_HEADER = 'x-request-id';
const ACCEPTED_REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

const SENSITIVE_FIELDS = [
  'email',
  'phone',
  'phoneNumber',
  'password',
  'passwordHash',
  'otp',
  'emailCode',
  'codeHash',
  'token',
  'tokenHash',
  'handle',
  'qrHandle',
  'accessToken',
  'refreshToken',
  'idToken',
  'deviceToken',
  'secret',
  'qrSecret',
  'qrSecretKey',
  'authSecret',
];

export const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  ...SENSITIVE_FIELDS.flatMap((field) => [field, `*.${field}`, `*.*.${field}`]),
];

type Middleware = (
  request: Request & { id?: string },
  response: Response,
  next: NextFunction,
) => void;

export function requestIdMiddleware(trustIncoming: boolean): Middleware {
  return (request, response, next) => {
    const incoming = request.headers[REQUEST_ID_HEADER];
    const id =
      trustIncoming && typeof incoming === 'string' && ACCEPTED_REQUEST_ID.test(incoming)
        ? incoming
        : newId();
    request.id = id;
    response.setHeader(REQUEST_ID_HEADER, id);
    next();
  };
}

export function loggerOptions(config: AppConfig): Params {
  return {
    pinoHttp: {
      level: config.logLevel,
      redact: { paths: REDACTED_PATHS, censor: '[Redacted]' },
      genReqId: (request) => (request as { id?: string }).id ?? newId(),
      autoLogging: { ignore: (request) => (request.url ?? '').startsWith('/api/v1/health') },
      customLogLevel: (_request, response, error) =>
        error || response.statusCode >= 500
          ? 'error'
          : response.statusCode >= 400
            ? 'warn'
            : 'info',
      serializers: {
        req: (request: { id?: string; method?: string; url?: string }) => ({
          id: request.id,
          method: request.method,
          path: (request.url ?? '').split('?')[0],
        }),
      },
      ...(config.nodeEnv === 'development'
        ? { transport: { target: 'pino-pretty', options: { singleLine: true } } }
        : {}),
    },
  };
}
