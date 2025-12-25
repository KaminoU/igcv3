/**
 * Safe regex utilities to prevent ReDoS attacks.
 * @module utils/regex
 */

import { RESOURCE_LIMITS } from '../config/constants';

/**
 * Safely test a regex pattern against an input string.
 * Protects against ReDoS by limiting input length.
 *
 * @param pattern - The regex pattern string from config
 * @param input - The input string to test
 * @returns Object with test result and any error
 */
export const safeRegexTest = (
  pattern: string,
  input: string
): { valid: boolean; error?: string } => {
  const maxLength = RESOURCE_LIMITS.MAX_REGEX_INPUT_LENGTH;

  // Guard against excessively long inputs that could trigger catastrophic backtracking
  if (input.length > maxLength) {
    return {
      valid: false,
      error: `Input exceeds maximum length of ${maxLength} characters`,
    };
  }

  try {
    const regex = new RegExp(pattern);
    return { valid: regex.test(input) };
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    return { valid: false, error: `Invalid regex pattern: ${message}` };
  }
};
