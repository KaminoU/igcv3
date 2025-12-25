/**
 * Unit tests for errors.ts
 * Tests error handling utilities.
 */

import { getErrorMessage, isError } from './errors';

// ─────────────────────────────────────────────────────────────────────────────
// isError tests
// ─────────────────────────────────────────────────────────────────────────────

describe('isError', () => {
  it('should return true for Error instances', () => {
    const error = new Error('test error');
    expect(isError(error)).toBe(true);
  });

  it('should return true for TypeError instances', () => {
    const error = new TypeError('type error');
    expect(isError(error)).toBe(true);
  });

  it('should return true for custom Error subclasses', () => {
    class CustomError extends Error {
      constructor(message: string) {
        super(message);
        this.name = 'CustomError';
      }
    }
    const error = new CustomError('custom error');
    expect(isError(error)).toBe(true);
  });

  it('should return false for strings', () => {
    expect(isError('not an error')).toBe(false);
  });

  it('should return false for numbers', () => {
    expect(isError(123)).toBe(false);
  });

  it('should return false for null', () => {
    expect(isError(null)).toBe(false);
  });

  it('should return false for undefined', () => {
    expect(isError(undefined)).toBe(false);
  });

  it('should return false for plain objects', () => {
    expect(isError({ message: 'fake error' })).toBe(false);
  });

  it('should return false for arrays', () => {
    expect(isError([])).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// getErrorMessage tests
// ─────────────────────────────────────────────────────────────────────────────

describe('getErrorMessage', () => {
  describe('Error instances', () => {
    it('should extract message from Error', () => {
      const error = new Error('test error message');
      expect(getErrorMessage(error)).toBe('test error message');
    });

    it('should extract message from TypeError', () => {
      const error = new TypeError('type error message');
      expect(getErrorMessage(error)).toBe('type error message');
    });

    it('should extract message from RangeError', () => {
      const error = new RangeError('range error message');
      expect(getErrorMessage(error)).toBe('range error message');
    });

    it('should extract message from custom Error subclass', () => {
      class CustomError extends Error {
        constructor(message: string) {
          super(message);
          this.name = 'CustomError';
        }
      }
      const error = new CustomError('custom error message');
      expect(getErrorMessage(error)).toBe('custom error message');
    });

    it('should handle Error with empty message', () => {
      const error = new Error('');
      expect(getErrorMessage(error)).toBe('');
    });
  });

  describe('string values', () => {
    it('should return string as-is', () => {
      expect(getErrorMessage('error string')).toBe('error string');
    });

    it('should handle empty string', () => {
      expect(getErrorMessage('')).toBe('');
    });

    it('should handle multiline strings', () => {
      const multiline = 'line1\nline2\nline3';
      expect(getErrorMessage(multiline)).toBe(multiline);
    });
  });

  describe('other types', () => {
    it('should convert number to string', () => {
      expect(getErrorMessage(123)).toBe('123');
    });

    it('should convert boolean to string', () => {
      expect(getErrorMessage(true)).toBe('true');
      expect(getErrorMessage(false)).toBe('false');
    });

    it('should convert null to string', () => {
      expect(getErrorMessage(null)).toBe('null');
    });

    it('should convert undefined to string', () => {
      expect(getErrorMessage(undefined)).toBe('undefined');
    });

    it('should convert plain object to string', () => {
      const obj = { message: 'test' };
      expect(getErrorMessage(obj)).toBe('[object Object]');
    });

    it('should convert array to string', () => {
      expect(getErrorMessage([1, 2, 3])).toBe('1,2,3');
    });

    it('should convert object with toString to string', () => {
      const obj = {
        toString() {
          return 'custom toString';
        },
      };
      expect(getErrorMessage(obj)).toBe('custom toString');
    });

    it('should handle symbol', () => {
      const sym = Symbol('test');
      expect(getErrorMessage(sym)).toBe('Symbol(test)');
    });
  });

  describe('edge cases', () => {
    it('should handle Error with stack trace', () => {
      const error = new Error('error with stack');
      // Message should not include stack trace
      expect(getErrorMessage(error)).toBe('error with stack');
      expect(getErrorMessage(error)).not.toContain('at ');
    });

    it('should handle thrown non-Error objects', () => {
      const thrown = { code: 'ERR_TEST', message: 'test error' };
      expect(getErrorMessage(thrown)).toBe('[object Object]');
    });

    it('should handle DOMException (browser-like errors)', () => {
      // Create a minimal DOMException-like object
      const domError = {
        name: 'NotFoundError',
        message: 'Not found',
        code: 8,
      };
      // Not an Error instance, so falls through to String()
      expect(getErrorMessage(domError)).toBe('[object Object]');
    });
  });
});
