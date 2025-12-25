/**
 * Path utilities for handling Windows-style paths on any platform.
 */
import path from 'path';

/**
 * Detects absolute Windows paths (drive letter or UNC).
 */
export const isWindowsPath = (p: string): boolean =>
  /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\');

/**
 * Returns the appropriate path module for the given path string.
 */
export const getPathModule = (p: string): typeof path => (isWindowsPath(p) ? path.win32 : path);

/**
 * Normalize path separators to a single separator.
 */
export const normalizeSeparators = (p: string, separator: string = '/'): string => {
  return p.replace(/[\\/]+/g, separator);
};
