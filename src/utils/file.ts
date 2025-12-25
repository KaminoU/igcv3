/**
 * File system utilities - Centralized helpers to avoid duplication.
 * @module utils/file
 */

import { format } from 'date-fns';
import * as fs from 'fs';
import * as path from 'path';

// ─────────────────────────────────────────────────────────────────────────────
// File Permissions Constants
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Standard file permissions for PKI files.
 * Use these to ensure consistent security across the codebase.
 */
export const FILE_PERMISSIONS = {
  /** Read-only for owner only (0o400) - Use for private keys */
  PRIVATE_KEY: 0o400,
  /** Read-only for everyone (0o444) - Use for certificates, CSRs, public keys */
  PUBLIC_DOC: 0o444,
  /** Temporary owner read/write (0o600) - Use to unlock read-only files before deletion */
  OWNER_RW: 0o600,
} as const;

/**
 * Check if a path exists.
 */
export const fileExists = (filePath: string): boolean => {
  return fs.existsSync(filePath);
};

/**
 * Check if a path exists and is a directory.
 * Uses single stat() call for better performance.
 */
export const isDirectory = (filePath: string): boolean => {
  try {
    return fs.statSync(filePath).isDirectory();
  } catch {
    return false;
  }
};

/**
 * Check if a path exists and is a file.
 * Uses single stat() call for better performance.
 */
export const isFile = (filePath: string): boolean => {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
};

/**
 * Ensure a directory exists, creating it recursively if needed.
 * @returns true if directory was created, false if it already existed
 */
export const ensureDir = (dirPath: string): boolean => {
  if (fs.existsSync(dirPath)) {
    return false;
  }
  fs.mkdirSync(dirPath, { recursive: true });
  return true;
};

export const fileExistsAsync = async (filePath: string): Promise<boolean> => {
  try {
    await fs.promises.access(filePath);
    return true;
  } catch {
    return false;
  }
};

export const isDirectoryAsync = async (dirPath: string): Promise<boolean> => {
  try {
    const stats = await fs.promises.stat(dirPath);
    return stats.isDirectory();
  } catch {
    return false;
  }
};

export const ensureDirAsync = async (dirPath: string): Promise<boolean> => {
  if (await fileExistsAsync(dirPath)) {
    return false;
  }
  await fs.promises.mkdir(dirPath, { recursive: true });
  return true;
};

export const ensureParentDirAsync = async (filePath: string): Promise<boolean> => {
  const dir = path.dirname(filePath);
  return ensureDirAsync(dir);
};

/**
 * Ensure the parent directory of a file path exists.
 * @returns true if directory was created, false if it already existed
 */
export const ensureParentDir = (filePath: string): boolean => {
  const dir = path.dirname(filePath);
  return ensureDir(dir);
};

/**
 * Read file content as UTF-8 string.
 * @param filePath - Path to file
 * @returns File content as string
 * @throws {Error} If file does not exist
 * @throws {Error} If file cannot be read (permissions, encoding)
 */
export const readTextFile = (filePath: string): string => {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }
  return fs.readFileSync(filePath, 'utf8');
};

/**
 * Read file content as binary Buffer.
 * @param filePath - Path to file
 * @returns File content as Buffer
 * @throws {Error} If file does not exist
 * @throws {Error} If file cannot be read (permissions)
 */
export const readBinaryFile = (filePath: string): Buffer => {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }
  return fs.readFileSync(filePath);
};

/**
 * Write content to file, creating parent directory if needed.
 * @param filePath - Path to write
 * @param content - String content to write
 * @throws {Error} If directory cannot be created (permissions)
 * @throws {Error} If file cannot be written (permissions, disk full)
 */
export const writeTextFile = (filePath: string, content: string): void => {
  ensureParentDir(filePath);
  fs.writeFileSync(filePath, content, 'utf8');
};

/**
 * Write binary content to file, creating parent directory if needed.
 * @param filePath - Path to write
 * @param content - Buffer content to write
 * @throws {Error} If directory cannot be created (permissions)
 * @throws {Error} If file cannot be written (permissions, disk full)
 */
export const writeBinaryFile = (filePath: string, content: Buffer): void => {
  ensureParentDir(filePath);
  fs.writeFileSync(filePath, content);
};

/**
 * Write a private key file with secure permissions (0o400).
 * This function enforces restrictive permissions to prevent accidental exposure.
 * @param filePath - Path to write the key file
 * @param content - Key content (PEM string or DER buffer)
 * @throws {Error} If directory cannot be created
 * @throws {Error} If file cannot be written
 */
export const writePrivateKeyFile = (filePath: string, content: string | Buffer): void => {
  ensureParentDir(filePath);
  const options: fs.WriteFileOptions = { mode: FILE_PERMISSIONS.PRIVATE_KEY };
  if (typeof content === 'string') {
    options.encoding = 'utf8';
  }
  fs.writeFileSync(filePath, content, options);
};

/**
 * Write a public document file with appropriate permissions (0o444).
 * Use for certificates, CSRs, and public keys.
 * @param filePath - Path to write the file
 * @param content - Document content
 * @throws {Error} If directory cannot be created
 * @throws {Error} If file cannot be written
 */
export const writePublicDocFile = (filePath: string, content: string | Buffer): void => {
  ensureParentDir(filePath);
  const options: fs.WriteFileOptions = { mode: FILE_PERMISSIONS.PUBLIC_DOC };
  if (typeof content === 'string') {
    options.encoding = 'utf8';
  }
  fs.writeFileSync(filePath, content, options);
};

/**
 * Copy a file to destination, creating parent directory if needed.
 * @param src - Source file path
 * @param dest - Destination file path
 * @param overwrite - If false, throws if destination exists
 * @throws {Error} If destination exists and overwrite is false
 * @throws {Error} If source file does not exist
 * @throws {Error} If copy operation fails (permissions)
 */
export const copyFile = (src: string, dest: string, overwrite = false): void => {
  if (!overwrite && fs.existsSync(dest)) {
    throw new Error(`Destination file already exists: ${dest}`);
  }
  ensureParentDir(dest);
  fs.copyFileSync(src, dest);
};

/**
 * Get all files in a directory matching given extensions.
 * @param dirPath Directory to scan
 * @param extensions Array of extensions to match (e.g., ['.pem', '.crt'])
 * @param recursive If true, scan subdirectories recursively
 */
export const getFilesWithExtensions = (
  dirPath: string,
  extensions: string[],
  recursive = false
): string[] => {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    return [];
  }

  const results: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);

    if (entry.isDirectory() && recursive) {
      results.push(...getFilesWithExtensions(fullPath, extensions, true));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (extensions.includes(ext)) {
        results.push(fullPath);
      }
    }
  }

  return results;
};

/**
 * Common certificate file extensions.
 */
export const CERT_EXTENSIONS = ['.pem', '.crt', '.cer', '.der'];

/**
 * CSR file extensions.
 */
export const CSR_EXTENSIONS = ['.csr'];

/**
 * Private key file extensions.
 */
export const KEY_EXTENSIONS = ['.key'];

/**
 * All PKI file extensions (certificates + CSRs).
 */
export const PKI_EXTENSIONS = [...CERT_EXTENSIONS, ...CSR_EXTENSIONS];

/**
 * All PKI-related file extensions (certificates + CSRs + keys).
 */
export const ALL_PKI_EXTENSIONS = [...PKI_EXTENSIONS, ...KEY_EXTENSIONS];

/**
 * Get certificate files from a directory.
 */
export const getCertificateFiles = (dirPath: string, recursive = false): string[] => {
  return getFilesWithExtensions(dirPath, CERT_EXTENSIONS, recursive);
};

/**
 * Result type for safe file operations.
 */
export interface SafeWriteResult {
  success: boolean;
  path: string;
  created: boolean;
  error?: string;
}

/**
 * Safely write a file with proper error handling.
 * @returns Result object indicating success/failure
 */
export const safeWriteFile = (
  filePath: string,
  content: string | Buffer,
  overwrite = false
): SafeWriteResult => {
  try {
    const exists = fs.existsSync(filePath);

    if (exists && !overwrite) {
      return {
        success: false,
        path: filePath,
        created: false,
        error: 'File already exists',
      };
    }

    ensureParentDir(filePath);

    if (typeof content === 'string') {
      fs.writeFileSync(filePath, content, 'utf8');
    } else {
      fs.writeFileSync(filePath, content);
    }

    return {
      success: true,
      path: filePath,
      created: !exists,
    };
  } catch (err: unknown) {
    return {
      success: false,
      path: filePath,
      created: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
};

/**
 * Get file size in bytes.
 * @returns Size in bytes, or -1 if file does not exist
 */
export const getFileSize = (filePath: string): number => {
  if (!fs.existsSync(filePath)) {
    return -1;
  }
  return fs.statSync(filePath).size;
};

/**
 * Format file size for display.
 */
export const formatFileSize = (bytes: number): string => {
  if (bytes < 0) return 'N/A';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

// ─────────────────────────────────────────────────────────────────────────────
// Conflict Handling
// ─────────────────────────────────────────────────────────────────────────────

/** Options for handling existing file conflicts. */
export interface ConflictOptions {
  /** Strategy: 'error' throws, 'archive' moves to backup, 'overwrite' deletes. */
  strategy: 'archive' | 'overwrite' | 'error';
  /** Force overwrite regardless of strategy. */
  force?: boolean;
  /** Directory for archived files (required if strategy is 'archive'). */
  archiveDir?: string;
  /** Archive filename format with placeholders: {{FILENAME}}, {{EXTENSION}}, {{TIMESTAMP}}. */
  archiveFormat?: string;
}

/** Result of conflict handling operation. */
export interface ConflictResult {
  /** Files that were archived (original path -> archive path). */
  archived: Array<{ from: string; to: string }>;
  /** Files that were deleted for overwrite. */
  deleted: string[];
}

/**
 * Handle existing files based on conflict strategy.
 * @param files - Array of file paths to check
 * @param options - Conflict handling options
 * @returns Result object with archived and deleted files
 * @throws {Error} If strategy is 'error' and files exist without force
 * @throws {Error} If archive directory is outside working directory (security)
 * @throws {Error} If archive file already exists (prevents data loss)
 */
export const handleExistingFiles = (files: string[], options: ConflictOptions): ConflictResult => {
  const result: ConflictResult = { archived: [], deleted: [] };
  const existing = files.filter((f) => fileExists(f));
  if (existing.length === 0) return result;

  const { strategy, force, archiveDir, archiveFormat } = options;

  if (strategy === 'error' && !force) {
    throw new Error(
      `Files already exist: ${existing.map((f) => path.basename(f)).join(', ')}. Use --force to overwrite or change conflict strategy.`
    );
  }

  if (strategy === 'archive' && !force) {
    const resolvedArchiveDir = archiveDir || path.join(path.dirname(files[0] as string), 'archive');
    const cwd = process.cwd();
    const normalizedArchiveDir = path.resolve(resolvedArchiveDir);
    const normalizedCwd = path.resolve(cwd);

    // Security: Validate archive directory is within current working directory
    if (
      !normalizedArchiveDir.startsWith(normalizedCwd + path.sep) &&
      normalizedArchiveDir !== normalizedCwd
    ) {
      throw new Error(
        `Archive directory must be within current working directory for safety. ` +
          `Got: ${resolvedArchiveDir}, CWD: ${cwd}`
      );
    }

    ensureDir(resolvedArchiveDir);

    const timestamp = format(new Date(), 'yyyyMMdd_HHmmss');
    const resolvedFormat = archiveFormat || '{{FILENAME}}.{{TIMESTAMP}}.bak{{EXTENSION}}';

    existing.forEach((file) => {
      const ext = path.extname(file);
      const name = path.basename(file, ext);

      const archiveName = resolvedFormat
        .replace(/{{FILENAME}}/g, name)
        .replace(/{{EXTENSION}}/g, ext)
        .replace(/{{TIMESTAMP}}/g, timestamp);

      const archivePath = path.join(resolvedArchiveDir, archiveName);

      if (fileExists(archivePath)) {
        throw new Error(
          `Archive file already exists: ${archiveName}. Aborting to prevent data loss. Please wait a second or clean up the archive.`
        );
      }

      fs.renameSync(file, archivePath);
      result.archived.push({ from: file, to: archivePath });
    });
  } else if (strategy === 'overwrite' || force) {
    // Force overwrite WITHOUT archive: Delete existing files
    existing.forEach((file) => {
      try {
        // Ensure file is writable before deletion (handles 0o400/0o444)
        fs.chmodSync(file, FILE_PERMISSIONS.OWNER_RW);
      } catch {
        // Ignore chmod errors (e.g. not owner), try unlink anyway
      }
      fs.unlinkSync(file);
      result.deleted.push(file);
    });
  }

  return result;
};
