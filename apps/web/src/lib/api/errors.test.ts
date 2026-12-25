import { describe, expect, it } from 'vitest';
import { ApiError, errorMessageKey, toApiError } from './errors';

describe('API errors', () => {
  it('keeps a known error code from the response body', () => {
    const error = toApiError({ code: 'MEMBER_NOT_FOUND', message: 'This member does not exist.' }, 404);

    expect(error).toMatchObject({ code: 'MEMBER_NOT_FOUND', status: 404 });
    expect(errorMessageKey(error)).toBe('errors.MEMBER_NOT_FOUND');
  });

  it.each([[{ code: 'SOMETHING_NEW' }], [undefined], ['<html>Bad gateway</html>']])(
    'treats %o as an internal error',
    (body) => {
      expect(toApiError(body, 502).code).toBe('INTERNAL_ERROR');
    },
  );

  it('falls back to the internal error text for anything that is not an API error', () => {
    expect(errorMessageKey(new TypeError('Failed to fetch'))).toBe('errors.INTERNAL_ERROR');
    expect(errorMessageKey(new ApiError('RATE_LIMITED', 429))).toBe('errors.RATE_LIMITED');
  });
});
