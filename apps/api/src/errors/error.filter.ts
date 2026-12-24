import type { ErrorCode, ErrorResponse } from '@gym/shared';
import {
  Catch,
  HttpException,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppError } from './app-error';
import { toLoggableError } from '../logging/loggable-error';
import { fromDatabaseError } from './database-errors';

const HTTP_STATUS_CODES: Record<number, { code: ErrorCode; message: string }> = {
  400: { code: 'VALIDATION_FAILED', message: 'The request is not valid.' },
  415: { code: 'VALIDATION_FAILED', message: 'The request body has an unsupported format.' },
  422: { code: 'VALIDATION_FAILED', message: 'The request is not valid.' },
  409: { code: 'CONFLICT', message: 'The request conflicts with the current state.' },
  401: { code: 'UNAUTHENTICATED', message: 'Sign in first.' },
  403: { code: 'FORBIDDEN', message: 'You are not allowed to do this.' },
  404: { code: 'NOT_FOUND', message: 'Not found.' },
  413: { code: 'PAYLOAD_TOO_LARGE', message: 'The request body is too large.' },
  429: { code: 'RATE_LIMITED', message: 'Too many requests. Try again in a minute.' },
  503: { code: 'SERVICE_UNAVAILABLE', message: 'The service is temporarily unavailable.' },
};

const INTERNAL = new AppError('INTERNAL_ERROR', 500, 'Something went wrong on our side.');

function statusOf(error: unknown): number | null {
  if (error instanceof HttpException) {
    return error.getStatus();
  }
  const status = (error as { status?: unknown; type?: unknown } | null)?.status;
  const isBodyParserError = typeof (error as { type?: unknown } | null)?.type === 'string';
  return isBodyParserError && typeof status === 'number' ? status : null;
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  const fromDatabase = fromDatabaseError(error);
  if (fromDatabase) {
    return fromDatabase;
  }
  const status = statusOf(error);
  if (status === null) {
    return INTERNAL;
  }
  const known = HTTP_STATUS_CODES[status];
  if (known) {
    return new AppError(known.code, status, known.message);
  }
  if (status >= 400 && status < 500) {
    return new AppError('BAD_REQUEST', status, 'The request cannot be handled.');
  }
  return INTERNAL;
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('ErrorFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { id?: string }>();
    const response = http.getResponse<Response>();
    const error = toAppError(exception);

    if (error.status >= 500) {
      this.logger.error(
        { error: toLoggableError(exception), requestId: request.id, path: request.path },
        'Request failed',
      );
    }

    const body: ErrorResponse = {
      code: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
      ...(request.id ? { requestId: request.id } : {}),
    };
    response.status(error.status).json(body);
  }
}
