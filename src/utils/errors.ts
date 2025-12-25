/**
 * Error handling utilities.
 * @module utils/errors
 */

/**
 * Type guard to check if a value is an Error instance.
 */
export const isError = (value: unknown): value is Error => {
  return value instanceof Error;
};

/**
 * Exhaustiveness check for discriminated unions.
 * Use in the default case of switch statements to ensure all cases are handled.
 * TypeScript will report a compile-time error if a case is missing.
 *
 * @param value - The value that should be of type `never` if all cases are handled
 * @param message - Optional custom error message
 * @returns Never returns - always throws
 * @throws {Error} Always throws with the unhandled value
 *
 * @example
 * type Shape = { kind: 'circle'; radius: number } | { kind: 'square'; size: number };
 *
 * function area(shape: Shape): number {
 *   switch (shape.kind) {
 *     case 'circle': return Math.PI * shape.radius ** 2;
 *     case 'square': return shape.size ** 2;
 *     default: return assertNever(shape.kind);
 *   }
 * }
 */
export const assertNever = (value: never, message?: string): never => {
  throw new Error(message ?? `Unexpected value: ${value}`);
};

/**
 * Extract error message from an unknown caught value.
 * Handles Error instances, strings, and other types safely.
 *
 * @param error - The caught error value (unknown type)
 * @returns A string message suitable for logging/display
 *
 * @example
 * try {
 *   // ...
 * } catch (error: unknown) {
 *   logger.error(`Operation failed: ${getErrorMessage(error)}`);
 * }
 */
export const getErrorMessage = (error: unknown): string => {
  if (isError(error)) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  return String(error);
};
