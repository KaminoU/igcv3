/**
 * Bundle command helper functions.
 * Extracted to reduce complexity in bundle.ts.
 * @module lib/bundle-helpers
 */

import fg from 'fast-glob';
import fs from 'fs/promises';
import * as forge from 'node-forge';
import path from 'path';
import { CERT_EXTENSIONS, formatFileSize, readTextFile } from '../utils/file';
import { normalizeSeparators } from '../utils/path-utils';
// Type-only import (no runtime cost) - actual functions lazy-loaded when needed
import type { CertificateInfo } from './cert-parser';
import { extractSKI, sortChainByAKI, validateChain } from './chain-validator';

export interface BundleHelpersLogger {
  debug: (message: string) => void;
  warn: (message: string) => void;
}

const NOOP_LOGGER: BundleHelpersLogger = {
  debug: () => undefined,
  warn: () => undefined,
};

/**
 * Certificate parse cache to avoid redundant crypto operations.
 * Maps file paths to parsed certificates.
 */
export interface CertCache {
  /** Cache for forge-parsed certificates (RSA) */
  forge: Map<string, forge.pki.Certificate | null>;
  /** Cache for universal-parsed certificates (RSA + ECDSA/Ed25519) */
  universal: Map<string, CertificateInfo | null>;
}

/**
 * Create a new empty certificate cache.
 */
export const createCertCache = (): CertCache => ({
  forge: new Map(),
  universal: new Map(),
});

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Universal certificate data supporting both RSA and ECDSA/Ed25519.
 */
export interface UniversalCertData {
  path: string;
  cert: CertificateInfo;
}

/**
 * Universal parse result supporting RSA + ECDSA/Ed25519.
 */
export interface UniversalParseResult {
  path: string;
  certs: UniversalCertData[];
  errors: string[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Legacy Parsing (RSA only via node-forge)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse a single certificate from a PEM file.
 * Returns null for ECDSA or unparseable certs.
 * @deprecated Use parseCertFileUniversal for RSA + ECDSA support.
 */
export const parseSingleCert = (certPath: string): forge.pki.Certificate | null => {
  try {
    const content = readTextFile(certPath);
    return forge.pki.certificateFromPem(content);
  } catch {
    // Expected: node-forge cannot parse ECDSA/Ed25519 certificates.
    // Fallback to null triggers universal parser in callers.
    return null;
  }
};

/**
 * Parse a single certificate with caching support.
 * Checks cache first, parses and caches on miss.
 */
const parseSingleCertCached = (
  certPath: string,
  cache?: CertCache
): forge.pki.Certificate | null => {
  if (!cache) {
    return parseSingleCert(certPath);
  }

  if (!cache.forge.has(certPath)) {
    const cert = parseSingleCert(certPath);
    cache.forge.set(certPath, cert);
  }

  return cache.forge.get(certPath) ?? null;
};

// ─────────────────────────────────────────────────────────────────────────────
// Universal Parsing (RSA + ECDSA/Ed25519)
// Uses lazy-loaded cert-parser for better startup performance.
// ─────────────────────────────────────────────────────────────────────────────

// Lazy-loaded cert-parser module cache
let _certParserModule: typeof import('./cert-parser') | null = null;

/**
 * Get cert-parser module (lazy-loaded on first access).
 */
const getCertParser = (): typeof import('./cert-parser') => {
  if (!_certParserModule) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
    _certParserModule = require('./cert-parser') as typeof import('./cert-parser');
  }
  return _certParserModule;
};

/**
 * Parse a single certificate from a PEM file.
 * Supports RSA, ECDSA, and Ed25519 certificates.
 * Lazy-loads cert-parser on first use.
 */
export const parseSingleCertUniversal = (certPath: string): CertificateInfo | null => {
  const { parseCertificate } = getCertParser();
  try {
    const content = readTextFile(certPath);
    return parseCertificate(content);
  } catch {
    // File not found, unreadable, or invalid certificate format.
    // Callers handle null gracefully (skip or report as error).
    return null;
  }
};

/**
 * Parse all certificates from a PEM file.
 * Supports RSA, ECDSA, and Ed25519 certificates.
 * Lazy-loads cert-parser on first use.
 */
export const parseCertFileUniversal = (certPath: string): UniversalParseResult => {
  const { parsePemCertificates } = getCertParser();
  try {
    const content = readTextFile(certPath);
    // Intentionally no logging in lib helpers

    const result = parsePemCertificates(content);
    // Intentionally no logging in lib helpers

    const certs: UniversalCertData[] = result.certs.map((cert) => ({
      path: certPath,
      cert,
    }));

    return { path: certPath, certs, errors: result.errorMessages };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { path: certPath, certs: [], errors: [msg] };
  }
};

/**
 * Check if a path contains glob patterns.
 */
const isGlobPattern = (p: string): boolean => {
  return /[*?[{]/.test(p);
};

/**
 * Collect certificate files from paths (files, directories, or glob patterns).
 * Supports glob patterns like *.pem, ./certs/*.crt, etc.
 */
export const collectCertFiles = async (paths: string[]): Promise<string[]> => {
  return collectCertFilesWithLogger(paths);
};

export const collectCertFilesWithLogger = async (
  paths: string[],
  logger: BundleHelpersLogger = NOOP_LOGGER
): Promise<string[]> => {
  const certFiles: string[] = [];

  for (const p of paths) {
    // Check if this is a glob pattern
    if (isGlobPattern(p)) {
      // Normalize backslashes to forward slashes for fast-glob (Windows compatibility)
      const normalizedPattern = normalizeSeparators(p, '/');
      const matches = await fg(normalizedPattern, { onlyFiles: true, absolute: true });
      if (matches.length === 0) {
        logger.warn(`No files matched pattern: ${p}`);
      }
      for (const match of matches) {
        const ext = path.extname(match).toLowerCase();
        if (CERT_EXTENSIONS.includes(ext)) {
          certFiles.push(match);
        }
      }
      continue;
    }

    let stat: Awaited<ReturnType<typeof fs.stat>>;
    try {
      stat = await fs.stat(p);
    } catch {
      logger.warn(`Path not found: ${p}`);
      continue;
    }

    if (stat.isDirectory()) {
      const entries = await fs.readdir(p, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (CERT_EXTENSIONS.includes(ext)) {
          certFiles.push(path.join(p, entry.name));
        }
      }
    } else if (stat.isFile()) {
      certFiles.push(p);
    }
  }

  return certFiles;
};

/**
 * Build bundle PEM content from certificate paths in order.
 */
export const buildBundleContent = async (
  leafPath: string,
  intermediates: string[],
  rootPath?: string
): Promise<string> => {
  const parts: string[] = [];
  const maxBundleSize = 10 * 1024 * 1024;
  const allFiles = [leafPath, ...intermediates];
  if (rootPath) allFiles.push(rootPath);

  let totalSize = 0;
  for (const file of allFiles) {
    let stat: Awaited<ReturnType<typeof fs.stat>>;
    try {
      stat = await fs.stat(file);
    } catch {
      throw new Error(`Certificate file not found: ${file}`);
    }
    totalSize += stat.size;
  }

  if (totalSize > maxBundleSize) {
    throw new Error(
      `Bundle size limit exceeded: ${formatFileSize(totalSize)} > ${formatFileSize(maxBundleSize)}. ` +
        `Please reduce the number or size of certificates.`
    );
  }

  // Add leaf
  const leafContent = (await fs.readFile(leafPath, 'utf8')).trim();
  parts.push(leafContent);

  // Add intermediates
  for (const interPath of intermediates) {
    const content = (await fs.readFile(interPath, 'utf8')).trim();
    parts.push(content);
  }

  // Add root if present
  if (rootPath) {
    const rootContent = (await fs.readFile(rootPath, 'utf8')).trim();
    parts.push(rootContent);
  }

  return parts.join('\n');
};

/**
 * Result of chain sorting with paths.
 */
export interface SortedChainPaths {
  sortedIntermediates: string[];
  sortedRoot: string | undefined;
  wasReordered: boolean;
  orphans: forge.pki.Certificate[];
  reorderLog: string[];
}

/**
 * Sort certificate paths by AKI/SKI matching.
 * Returns paths in correct chain order.
 */
export const sortChainPaths = (
  leafCert: forge.pki.Certificate,
  intermediatePaths: string[],
  rootPath: string | undefined
): SortedChainPaths => {
  return sortChainPathsWithLogger(leafCert, intermediatePaths, rootPath);
};

export const sortChainPathsWithLogger = (
  leafCert: forge.pki.Certificate,
  intermediatePaths: string[],
  rootPath: string | undefined,
  logger: BundleHelpersLogger = NOOP_LOGGER,
  cache?: CertCache
): SortedChainPaths => {
  // Parse all certs (with optional caching)
  const interCerts: Array<{ path: string; cert: forge.pki.Certificate }> = [];
  for (const interPath of intermediatePaths) {
    const cert = parseSingleCertCached(interPath, cache);
    if (cert) {
      interCerts.push({ path: interPath, cert });
    } else {
      logger.warn(`Could not parse intermediate: ${interPath} (possibly ECDSA)`);
    }
  }

  let rootCert: forge.pki.Certificate | null = null;
  if (rootPath) {
    rootCert = parseSingleCertCached(rootPath, cache);
    if (!rootCert) {
      logger.warn(`Could not parse root certificate: ${rootPath} (possibly ECDSA)`);
    }
  }

  // If nothing to sort, return original order
  if (interCerts.length === 0 && !rootCert) {
    return {
      sortedIntermediates: intermediatePaths,
      sortedRoot: rootPath,
      wasReordered: false,
      orphans: [],
      reorderLog: [],
    };
  }

  // Combine all non-leaf certs for sorting
  const allOthers = [...interCerts.map((ic) => ic.cert)];
  if (rootCert) allOthers.push(rootCert);

  // Sort by AKI/SKI
  const sortResult = sortChainByAKI(leafCert, allOthers);

  // Rebuild paths in sorted order
  const sortedPaths: string[] = [];

  // Skip leaf (index 0), process sorted certs
  for (let i = 1; i < sortResult.sorted.length; i++) {
    const sortedCert = sortResult.sorted[i]!;
    const sortedSKI = extractSKI(sortedCert);

    // Check if this is the root
    if (rootCert && sortedSKI === extractSKI(rootCert)) {
      continue; // Keep root separate
    }

    // Find matching intermediate path
    const match = interCerts.find((ic) => extractSKI(ic.cert) === sortedSKI);
    if (match) {
      sortedPaths.push(match.path);
    }
  }

  return {
    sortedIntermediates: sortedPaths,
    sortedRoot: rootPath,
    wasReordered: sortResult.wasReordered,
    orphans: sortResult.orphans,
    reorderLog: sortResult.reorderLog,
  };
};

/**
 * Generate default bundle filename from certificate path.
 * Handles both Unix and Windows-style paths on any platform.
 */
export const getDefaultBundleFilename = (leafPath: string): string => {
  // Normalize path separators for cross-platform compatibility
  const normalizedPath = normalizeSeparators(leafPath, '/');
  const basename = normalizedPath.split('/').pop() ?? normalizedPath;
  const name = basename.replace(/\.[^.]+$/, '');
  return `${name}.bundle.pem`;
};

/**
 * Generate default bundle filename from certificate CN.
 */
export const getDefaultBundleFilenameFromCN = (cn: string): string => {
  const safeCN = cn.replace(/[^a-zA-Z0-9.-]/g, '_');
  return `${safeCN}.bundle.pem`;
};

/**
 * Validate and sort chain, returning detailed result.
 */
export interface ChainSortValidationResult {
  isValid: boolean;
  sortedIntermediates: string[];
  sortedRoot: string | undefined;
  chain: forge.pki.Certificate[];
  wasReordered: boolean;
  orphans: forge.pki.Certificate[];
  reorderLog: string[];
  errors: string[];
}

/**
 * Validate and sort a chain from paths.
 * Pure function - no UI interaction.
 */
export const validateAndSortChain = (
  leafPath: string,
  intermediatePaths: string[],
  rootPath: string | undefined,
  logger: BundleHelpersLogger = NOOP_LOGGER,
  cache?: CertCache
): ChainSortValidationResult => {
  // Parse leaf (with optional caching)
  const leafCert = parseSingleCertCached(leafPath, cache);
  if (!leafCert) {
    return {
      isValid: false,
      sortedIntermediates: intermediatePaths,
      sortedRoot: rootPath,
      chain: [],
      wasReordered: false,
      orphans: [],
      reorderLog: [],
      errors: ['Could not parse leaf certificate (possibly ECDSA)'],
    };
  }

  // Sort chain by AKI/SKI (with optional caching)
  const sorted = sortChainPathsWithLogger(leafCert, intermediatePaths, rootPath, logger, cache);

  // Rebuild chain for validation (using cache)
  const chain: forge.pki.Certificate[] = [leafCert];

  for (const interPath of sorted.sortedIntermediates) {
    const cert = parseSingleCertCached(interPath, cache);
    if (cert) chain.push(cert);
  }

  if (sorted.sortedRoot) {
    const rootCert = parseSingleCertCached(sorted.sortedRoot, cache);
    if (rootCert) chain.push(rootCert);
  }

  // Validate chain
  const validation = validateChain(chain);

  return {
    isValid: validation.allValid,
    sortedIntermediates: sorted.sortedIntermediates,
    sortedRoot: sorted.sortedRoot,
    chain,
    wasReordered: sorted.wasReordered,
    orphans: sorted.orphans,
    reorderLog: sorted.reorderLog,
    errors: validation.errors,
  };
};
