import type { ErrorResponse } from '@gym/shared';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

export const ALLOWED_AUTH_ROUTES: readonly (readonly [method: string, path: string])[] = [
  ['POST', '/email-otp/send-verification-otp'],
  ['POST', '/sign-in/email-otp'],
  ['GET', '/get-session'],
  ['POST', '/sign-out'],
];

type Middleware = (request: Request, response: Response, next: NextFunction) => void;

function routeOf(basePath: string, url: string): string {
  const path = url.split('?')[0] ?? '';
  const withinBase = path.startsWith(basePath) ? path.slice(basePath.length) : path;
  return withinBase.length > 1 ? withinBase.replace(/\/+$/, '') : withinBase;
}

export function isAllowedAuthRoute(basePath: string, method: string, url: string): boolean {
  const route = routeOf(basePath, url);
  return ALLOWED_AUTH_ROUTES.some(
    ([allowedMethod, allowedPath]) => allowedMethod === method && allowedPath === route,
  );
}

export function authRouteAllowlist(basePath: string): Middleware {
  return (request, response, next) => {
    if (isAllowedAuthRoute(basePath, request.method, request.originalUrl)) {
      next();
      return;
    }
    const body: ErrorResponse = {
      code: 'NOT_FOUND',
      message: 'Not found.',
      ...(typeof request.id === 'string' ? { requestId: request.id } : {}),
    };
    response.status(404).json(body);
  };
}

export const SIGN_IN_ROUTE = '/sign-in/email-otp';

export function uniformSignInFailures(basePath: string): Middleware {
  return (request, response, next) => {
    if (request.method === 'POST' && routeOf(basePath, request.originalUrl) === SIGN_IN_ROUTE) {
      const writeHead = response.writeHead.bind(response) as (
        status: number,
        ...rest: unknown[]
      ) => Response;
      response.writeHead = ((status: number, ...rest: unknown[]) =>
        writeHead(
          status >= 400 && status !== 429 ? 400 : status,
          ...rest,
        )) as Response['writeHead'];
    }
    next();
  };
}

export function authRequestLogger(basePath: string): Middleware {
  const logger = new Logger('AuthHttp');
  return (request, response, next) => {
    const started = Date.now();
    response.on('finish', () => {
      const entry = {
        requestId: typeof request.id === 'string' ? request.id : undefined,
        method: request.method,
        path: `${basePath}${routeOf(basePath, request.originalUrl)}`,
        statusCode: response.statusCode,
        durationMs: Date.now() - started,
      };
      if (response.statusCode >= 400) {
        logger.warn(entry, 'Auth request refused');
      } else {
        logger.log(entry, 'Auth request completed');
      }
    });
    next();
  };
}
