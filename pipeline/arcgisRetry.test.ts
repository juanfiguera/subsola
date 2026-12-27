import { describe, expect, it } from 'vitest';
import { isRetryableArcgisError } from './arcgisRetry';

describe('isRetryableArcgisError', () => {
  it('retries a busy server and a query that ran out of time', () => {
    expect(
      isRetryableArcgisError({ code: 500, message: 'Wait timeout for the request exceeded' }),
    ).toBe(true);
    expect(isRetryableArcgisError({ code: 504, message: '' })).toBe(true);
    expect(
      isRetryableArcgisError({
        code: 400,
        message: 'Cannot perform query. Invalid query parameters.',
        details: ['Unable to perform query. Please check your parameters.'],
      }),
    ).toBe(true);
  });

  it("doesn't retry a real refusal, such as a new sign-in or a bad field", () => {
    expect(isRetryableArcgisError({ code: 499, message: 'Token Required' })).toBe(false);
    expect(isRetryableArcgisError({ code: 498, message: 'Invalid Token' })).toBe(false);
    expect(
      isRetryableArcgisError({ code: 400, message: "'Invalid field: FOO' parameter is invalid" }),
    ).toBe(false);
    expect(isRetryableArcgisError({ code: 403, message: 'You do not have permissions' })).toBe(
      false,
    );
  });

  it('leaves a body with no error alone', () => {
    expect(isRetryableArcgisError(undefined)).toBe(false);
    expect(isRetryableArcgisError({})).toBe(false);
  });
});
