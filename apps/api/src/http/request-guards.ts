import type { ErrorResponse } from '@gym/shared';
import type { NextFunction, Request, Response } from 'express';

export const CLIENT_IP_HEADER = 'x-gym-client-ip';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

type Middleware = (request: Request, response: Response, next: NextFunction) => void;

export function clientIpMiddleware(): Middleware {
  return (request, _response, next) => {
    if (request.ip) {
      request.headers[CLIENT_IP_HEADER] = request.ip;
    } else {
      Reflect.deleteProperty(request.headers, CLIENT_IP_HEADER);
    }
    next();
  };
}

export function originCheckMiddleware(appOrigin: string): Middleware {
  return (request, response, next) => {
    const origin = request.headers.origin;
    const sendsCookie = request.headers.cookie !== undefined;
    const allowed =
      SAFE_METHODS.has(request.method) ||
      origin === appOrigin ||
      (origin === undefined && !sendsCookie);
    if (allowed) {
      next();
      return;
    }
    const body: ErrorResponse = {
      code: 'FORBIDDEN',
      message: 'This request must come from the web app.',
      ...(typeof request.id === 'string' ? { requestId: request.id } : {}),
    };
    response.status(403).json(body);
  };
}
