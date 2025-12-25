/**
 * Output path resolution utilities.
 * Provides a unified way to handle --out option across all commands.
 */
import fs from 'fs';
import path from 'path';
import { ensureDirAsync, fileExistsAsync, isDirectoryAsync } from './file';
import { logger } from './logger';
import { getPathModule, isWindowsPath } from './path-utils';

/** Check if error is a Node.js ENOENT error (file/dir not found). */
const isEnoent = (error: unknown): boolean => {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
};

/**
 * Options for resolving output path.
 */
export interface OutputPathOptions {
  /** The --out value from CLI (can be directory or full file path) */
  out?: string;
  /** Default directory if --out is not provided */
  defaultDir?: string;
  /** Default filename (with extension) if only directory is provided */
  defaultFilename: string;
  /** File extension to ensure (e.g., '.pem', '.csr') */
  extension?: string;
  /** Create directory if it doesn't exist */
  createDir?: boolean;
  /** Allowed output directories (strict allowlist) */
  allowedDirs: string[];
}

/**
 * Result of output path resolution.
 */
export interface OutputPathResult {
  /** Full resolved file path */
  filePath: string;
  /** Directory part */
  directory: string;
  /** Filename part (with extension) */
  filename: string;
  /** Whether the directory was created */
  dirCreated: boolean;
}

/**
 * Check if a path looks like a directory (ends with separator or exists as dir).
 */
const isDirectoryPath = async (p: string): Promise<boolean> => {
  const pathModule = getPathModule(p);
  // Ends with path separator → definitely a directory
  if (p.endsWith('/') || p.endsWith('\\')) {
    return true;
  }

  // Exists and is a directory
  if (await isDirectoryAsync(p)) {
    return true;
  }

  // Has no extension and doesn't exist → assume directory
  // (e.g., "./output" when output folder doesn't exist yet)
  const ext = pathModule.extname(p);
  if (!ext && !(await fileExistsAsync(p))) {
    return true;
  }

  return false;
};

/**
 * Ensure filename has the correct extension.
 */
const ensureExtension = (filename: string, extension?: string): string => {
  if (!extension) return filename;

  const normalizedExt = extension.startsWith('.') ? extension : `.${extension}`;
  if (filename.toLowerCase().endsWith(normalizedExt.toLowerCase())) {
    return filename;
  }

  return `${filename}${normalizedExt}`;
};
const resolvePathForCompare = (p: string, isWindowsPath: boolean): string => {
  const resolver = isWindowsPath ? path.win32.resolve : path.resolve;
  return resolver(p);
};

const getExistingParent = async (
  resolved: string,
  isWindowsPath: boolean
): Promise<{ parent: string; suffix: string[] }> => {
  const parts: string[] = [];
  let current = resolved;
  const dirname = isWindowsPath ? path.win32.dirname : path.dirname;
  const basename = isWindowsPath ? path.win32.basename : path.basename;

  let foundParent = false;
  while (!foundParent) {
    try {
      await fs.promises.stat(current);
      foundParent = true;
    } catch (error: unknown) {
      if (!isEnoent(error)) {
        throw error;
      }
      const next = dirname(current);
      if (next === current) {
        break;
      }
      parts.unshift(basename(current));
      current = next;
    }
  }

  return { parent: current, suffix: parts };
};

const realpathWithFallback = async (resolved: string, isWindowsPath: boolean): Promise<string> => {
  if (isWindowsPath && path.sep !== '\\') {
    return resolved;
  }

  const { parent, suffix } = await getExistingParent(resolved, isWindowsPath);

  let parentReal = parent;
  try {
    parentReal = await fs.promises.realpath(parent);
  } catch {
    parentReal = parent;
  }

  if (suffix.length === 0) {
    return parentReal;
  }

  const joiner = isWindowsPath ? path.win32.join : path.join;
  return joiner(parentReal, ...suffix);
};

/**
 * Resolve and normalize paths for comparisons.
 * Handles Windows paths even when running on non-Windows platforms.
 */
const normalizeForCompare = async (p: string): Promise<string> => {
  const windowsPath = isWindowsPath(p);
  const resolved = resolvePathForCompare(p, windowsPath);
  const realPath = await realpathWithFallback(resolved, windowsPath);
  const normalized = windowsPath ? path.win32.normalize(realPath) : path.normalize(realPath);
  return windowsPath || path.sep === '\\' ? normalized.toLowerCase() : normalized;
};

/**
 * Enforce allowed output directories.
 */
export const ensureAllowedOutputDirs = (allowedDirs: string[]): string[] => {
  if (!allowedDirs || allowedDirs.length === 0) {
    logger.warn('storage.paths.allowedOutputDirs is empty; refusing to write outputs.');
    throw new Error('No allowed output directories configured (storage.paths.allowedOutputDirs).');
  }
  return allowedDirs;
};

export const assertAllowedOutputPath = async (
  targetPath: string,
  allowedDirs: string[]
): Promise<void> => {
  const normalizedTarget = await normalizeForCompare(targetPath);
  const isAllowed = (
    await Promise.all(
      allowedDirs.map(async (dir) => {
        const normalizedDir = await normalizeForCompare(dir);
        return normalizedDir;
      })
    )
  ).some((normalizedDir) => {
    const separator = normalizedDir.includes('\\') ? '\\' : path.sep;
    const prefix = normalizedDir.endsWith(separator) ? normalizedDir : normalizedDir + separator;
    return normalizedTarget === normalizedDir || normalizedTarget.startsWith(prefix);
  });

  if (!isAllowed) {
    throw new Error(
      `Output path not allowed: ${targetPath}. Allowed directories: ${allowedDirs.join(', ')}`
    );
  }
};

/**
 * Resolve output path from --out option.
 *
 * Behavior:
 * - If --out is a directory (exists as dir, ends with /, or has no extension):
 *   → Use defaultFilename in that directory
 * - If --out is a file path:
 *   → Use it directly (ensure extension if specified)
 * - If --out is not provided:
 *   → Use defaultDir + defaultFilename
 *
 * @example
 * // Directory input
 * await resolveOutputPath({ out: './certs/', defaultFilename: 'cert.pem' })
 * // → { filePath: './certs/cert.pem', directory: './certs', filename: 'cert.pem' }
 *
 * // File path input
 * await resolveOutputPath({ out: './certs/my-cert.pem', defaultFilename: 'cert.pem' })
 * // → { filePath: './certs/my-cert.pem', directory: './certs', filename: 'my-cert.pem' }
 *
 * // No input (use defaults)
 * await resolveOutputPath({ defaultDir: './certs', defaultFilename: 'cert.pem' })
 * // → { filePath: './certs/cert.pem', directory: './certs', filename: 'cert.pem' }
 */
export const resolveOutputPath = async (options: OutputPathOptions): Promise<OutputPathResult> => {
  const {
    out,
    defaultDir = '.',
    defaultFilename,
    extension,
    createDir = true,
    allowedDirs,
  } = options;

  const pathModule = getPathModule(out ?? defaultDir ?? '.');

  let directory: string;
  let filename: string;
  let dirCreated = false;

  if (!out) {
    // No --out provided: use defaults
    directory = defaultDir;
    filename = ensureExtension(defaultFilename, extension);
  } else if (await isDirectoryPath(out)) {
    // --out is a directory
    directory = out.replace(/[/\\]$/, ''); // Remove trailing separator
    filename = ensureExtension(defaultFilename, extension);
  } else {
    // --out is a file path
    directory = pathModule.dirname(out);
    filename = ensureExtension(pathModule.basename(out), extension);
  }

  const candidatePath = pathModule.resolve(directory, filename);
  const normalizedAllowedDirs = ensureAllowedOutputDirs(allowedDirs);
  await assertAllowedOutputPath(candidatePath, normalizedAllowedDirs);

  // Create directory if needed
  if (createDir && !(await fileExistsAsync(directory))) {
    dirCreated = await ensureDirAsync(directory);
  }

  const filePath = pathModule.join(directory, filename);

  return { filePath, directory, filename, dirCreated };
};
