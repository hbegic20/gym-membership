import {
  ConflictException,
  MethodNotAllowedException,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { describe, expect, it } from 'vitest';
import { AppError } from './app-error';
import { toAppError } from './error.filter';

const bodyParserError = (type: string, status: number) =>
  Object.assign(new Error('raw parser message'), { type, status });

describe('toAppError', () => {
  it('passes an AppError through unchanged', () => {
    const error = new AppError('FORBIDDEN', 403, 'Owners only.');

    expect(toAppError(error)).toBe(error);
  });

  it.each([
    [new NotFoundException('Cannot GET /api/v1/nope'), 'NOT_FOUND', 404],
    [new PayloadTooLargeException(), 'PAYLOAD_TOO_LARGE', 413],
    [new ThrottlerException(), 'RATE_LIMITED', 429],
    [bodyParserError('entity.parse.failed', 400), 'VALIDATION_FAILED', 400],
    [bodyParserError('entity.too.large', 413), 'PAYLOAD_TOO_LARGE', 413],
    [Object.assign(new Error('x'), { code: 'GY002' }), 'INVALID_STORNO', 422],
    [bodyParserError('charset.unsupported', 415), 'VALIDATION_FAILED', 415],
    [new MethodNotAllowedException(), 'BAD_REQUEST', 405],
    [new ConflictException(), 'CONFLICT', 409],
  ])('maps %s to %s', (error, code, status) => {
    expect(toAppError(error)).toMatchObject({ code, status });
  });

  it('replaces Nest and parser messages with our own, which never echo input', () => {
    expect(toAppError(new NotFoundException('Cannot GET /api/v1/members?q=ana@x.ba')).message).toBe(
      'Not found.',
    );
    expect(toAppError(bodyParserError('entity.parse.failed', 400)).message).not.toContain('raw');
  });

  it.each([
    ['a plain error', new Error('database password is hunter2')],
    [
      'an append-only violation',
      Object.assign(new Error('payments is append-only'), { code: 'GY001' }),
    ],
    ['a thrown string', 'boom'],
    ['an error with a status but no parser type', Object.assign(new Error('x'), { status: 400 })],
  ])('turns %s into an internal error without its message', (_case, error) => {
    expect(toAppError(error)).toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 500,
      message: 'Something went wrong on our side.',
    });
  });
});
