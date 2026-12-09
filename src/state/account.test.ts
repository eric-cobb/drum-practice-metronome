import { describe, expect, it } from 'vitest';
import {
  errorCode,
  shouldFallBackToRedirect,
  signInErrorMessage,
} from './account';

const err = (code: string) => Object.assign(new Error(code), { code });

describe('sign-in error handling', () => {
  it('reads Firebase error codes', () => {
    expect(errorCode(err('auth/popup-blocked'))).toBe('auth/popup-blocked');
    expect(errorCode(new Error('x'))).toBe('');
    expect(errorCode(null)).toBe('');
  });

  it('stays quiet when you close the popup', () => {
    expect(signInErrorMessage(err('auth/popup-closed-by-user'))).toBeNull();
    expect(signInErrorMessage(err('auth/cancelled-popup-request'))).toBeNull();
  });

  it('explains network and setup problems', () => {
    expect(signInErrorMessage(err('auth/network-request-failed'))).toMatch(
      /connection/,
    );
    expect(signInErrorMessage(err('auth/unauthorized-domain'))).toMatch(
      /isn't set up/,
    );
    expect(signInErrorMessage(new Error('boom'))).toMatch(/failed/);
  });

  it('falls back to a redirect only when a popup cannot work', () => {
    expect(shouldFallBackToRedirect(err('auth/popup-blocked'))).toBe(true);
    expect(
      shouldFallBackToRedirect(
        err('auth/operation-not-supported-in-this-environment'),
      ),
    ).toBe(true);
    expect(shouldFallBackToRedirect(err('auth/popup-closed-by-user'))).toBe(
      false,
    );
  });
});
