/**
 * Chain validation utilities for AKI/SKI verification.
 * Used by both inspect and bundle commands.
 *
 * NOTE: This module provides forge-based wrappers around cert-parser.ts functions.
 * For universal (RSA + ECDSA) support, use cert-parser.ts directly.
 */
import forge from 'node-forge';
import { Status } from '../utils/formatting';
import { logger } from '../utils/logger';
import { extractAKIFromForge, extractSKIFromForge } from './cert-parser';

/**
 * Result of chain link validation.
 */
export interface ChainLink {
  cert: forge.pki.Certificate;
  ski: string | null;
  aki: string | null;
  isValid: boolean;
  validationError?: string;
}

/**
 * Result of full chain validation.
 */
export interface ChainValidationResult {
  links: ChainLink[];
  allValid: boolean;
  errors: string[];
}

/**
 * Extract Subject Key Identifier (SKI) from certificate.
 * Wrapper around cert-parser's extractSKIFromForge for API compatibility.
 */
export const extractSKI = (cert: forge.pki.Certificate): string | null => {
  return extractSKIFromForge(cert);
};

/**
 * Extract Authority Key Identifier (AKI) from certificate.
 * Wrapper around cert-parser's extractAKIFromForge for API compatibility.
 */
export const extractAKI = (cert: forge.pki.Certificate): string | null => {
  return extractAKIFromForge(cert);
};

/**
 * Validate certificate chain using AKI/SKI matching.
 * Chain order: [leaf, intermediate(s), root]
 * Each cert's AKI should match its issuer's (next cert's) SKI.
 */
export const validateChain = (certs: forge.pki.Certificate[]): ChainValidationResult => {
  const links: ChainLink[] = [];
  const errors: string[] = [];
  let allValid = true;

  // First pass: extract SKI/AKI for all certs
  for (const cert of certs) {
    const ski = extractSKI(cert);
    const aki = extractAKI(cert);

    links.push({
      cert,
      ski,
      aki,
      isValid: true,
    });
  }

  // Second pass: validate AKI matches issuer's SKI
  for (let i = 0; i < links.length - 1; i++) {
    const link = links[i];
    const issuerLink = links[i + 1];

    // Guard clause: skip if links are undefined (shouldn't happen with bounds check)
    if (!link || !issuerLink) {
      continue;
    }

    if (link.aki && issuerLink.ski) {
      if (link.aki !== issuerLink.ski) {
        link.isValid = false;
        allValid = false;
        const error = `Certificate ${i} AKI (${link.aki.substring(0, 16)}...) does not match certificate ${i + 1} SKI (${issuerLink.ski.substring(0, 16)}...)`;
        link.validationError = error;
        errors.push(error);
      }
    } else if (!link.aki && i < links.length - 1) {
      // Missing AKI on non-root cert is suspicious but not fatal
      link.validationError = 'No AKI (cannot verify chain link)';
    }
  }

  return { links, allValid, errors };
};

/**
 * Parse PEM content and extract all certificates.
 */
export const parsePemCertificates = (pemContent: string): forge.pki.Certificate[] => {
  const certs: forge.pki.Certificate[] = [];
  const parseErrors: string[] = [];
  const regex = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;
  const matches = pemContent.match(regex);

  if (matches) {
    for (const pem of matches) {
      try {
        const cert = forge.pki.certificateFromPem(pem);
        certs.push(cert);
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        parseErrors.push(message);
      }
    }
  }

  if (parseErrors.length > 0 && process.env.NODE_ENV !== 'test') {
    logger.debug(`Skipped ${parseErrors.length} certificate block(s) that could not be parsed.`);
  }

  return certs;
};

/**
 * Get Common Name from certificate subject.
 */
export const getCN = (cert: forge.pki.Certificate): string => {
  const cn = cert.subject.getField('CN');
  return cn?.value || 'Unknown';
};

/**
 * Result of chain sorting operation.
 */
export interface SortChainResult {
  /** Sorted certificates in correct chain order: [leaf, intermediate(s), root] */
  sorted: forge.pki.Certificate[];
  /** Whether any reordering was performed */
  wasReordered: boolean;
  /** Certificates that couldn't be placed in the chain (orphans) */
  orphans: forge.pki.Certificate[];
  /** Human-readable description of reordering for logging */
  reorderLog: string[];
}

/**
 * Sort certificates by AKI/SKI to form a valid chain.
 * Starting from a leaf certificate, builds the chain by matching
 * each certificate's AKI with the next certificate's SKI.
 *
 * @param leaf The leaf certificate (starting point of the chain)
 * @param others Array of intermediate and root certificates (in any order)
 * @returns SortChainResult with sorted chain and metadata
 */
export const sortChainByAKI = (
  leaf: forge.pki.Certificate,
  others: forge.pki.Certificate[]
): SortChainResult => {
  const sorted: forge.pki.Certificate[] = [leaf];
  const remaining = [...others];
  const reorderLog: string[] = [];
  const originalOrder = others.map((c) => getCN(c));

  const bySki = new Map<string, forge.pki.Certificate[]>();
  for (const cert of remaining) {
    const ski = extractSKI(cert);
    if (!ski) continue;
    const bucket = bySki.get(ski);
    if (bucket) {
      bucket.push(cert);
    } else {
      bySki.set(ski, [cert]);
    }
  }

  let current = leaf;
  let iterations = 0;
  const maxIterations = remaining.length + 1; // Safety limit
  const used = new Set<forge.pki.Certificate>();

  while (iterations < maxIterations) {
    iterations++;
    const currentAKI = extractAKI(current);

    if (!currentAKI) {
      // Current cert has no AKI - it might be self-signed (root)
      // Move remaining certs to orphans
      break;
    }

    const candidates = bySki.get(currentAKI);
    if (!candidates || candidates.length === 0) {
      // No matching issuer found - either chain is broken or we're done
      break;
    }

    const issuer = candidates.shift();
    if (!issuer) {
      break;
    }
    if (candidates.length === 0) {
      bySki.delete(currentAKI);
    }

    used.add(issuer);
    sorted.push(issuer);
    current = issuer;
  }

  // Check if reordering happened by comparing with original order
  const sortedOthers = sorted.slice(1).map((c) => getCN(c));
  const wasReordered =
    sortedOthers.length !== originalOrder.length ||
    sortedOthers.some((cn, i) => cn !== originalOrder[i]);

  if (wasReordered && sortedOthers.length > 0) {
    reorderLog.push(`Chain auto-sorted by AKI/SKI matching:`);
    sorted.forEach((cert, i) => {
      const prefix = i === 0 ? '  📄 Leaf' : i === sorted.length - 1 ? '  🔐 Root' : `  📋 Int${i}`;
      reorderLog.push(`${prefix}: ${getCN(cert)}`);
    });
  }

  const orphans = remaining.filter((cert) => !used.has(cert));

  return {
    sorted,
    wasReordered,
    orphans,
    reorderLog,
  };
};

/**
 * Result of automatic chain role detection.
 */
export interface DetectedChainRoles {
  /** The leaf certificate (end-entity, not issuer of any other cert) */
  leaf: forge.pki.Certificate | null;
  /** All leaf candidates (when multiple chains detected) */
  allLeafCandidates: forge.pki.Certificate[];
  /** Intermediate certificates (issue others but are not self-signed) */
  intermediates: forge.pki.Certificate[];
  /** The root certificate (self-signed) */
  root: forge.pki.Certificate | null;
  /** Certificates that couldn't be classified */
  unclassified: forge.pki.Certificate[];
  /** Human-readable detection log */
  detectionLog: string[];
}

/**
 * Check if a certificate is self-signed (root CA).
 * A certificate is self-signed if subject equals issuer.
 */
export const isSelfSigned = (cert: forge.pki.Certificate): boolean => {
  const subject = cert.subject.attributes
    .map((a) => `${a.shortName}=${a.value}`)
    .sort()
    .join(',');
  const issuer = cert.issuer.attributes
    .map((a) => `${a.shortName}=${a.value}`)
    .sort()
    .join(',');
  return subject === issuer;
};

/** Collected SKI/AKI data for chain analysis */
interface SkiAkiData {
  allSKIs: Map<string, forge.pki.Certificate>;
  allAKIs: Set<string>;
}

/**
 * Collect all SKIs and AKIs from certificates.
 */
const collectSkiAki = (certs: forge.pki.Certificate[]): SkiAkiData => {
  const allSKIs = new Map<string, forge.pki.Certificate>();
  const allAKIs = new Set<string>();

  for (const cert of certs) {
    const ski = extractSKI(cert);
    const aki = extractAKI(cert);
    if (ski) allSKIs.set(ski, cert);
    if (aki) allAKIs.add(aki);
  }

  return { allSKIs, allAKIs };
};

/** Result of root detection */
interface RootDetectionResult {
  root: forge.pki.Certificate | null;
  nonRoots: forge.pki.Certificate[];
  log: string[];
}

/**
 * Detect root certificate (self-signed).
 */
const detectRoot = (certs: forge.pki.Certificate[]): RootDetectionResult => {
  let root: forge.pki.Certificate | null = null;
  const nonRoots: forge.pki.Certificate[] = [];
  const log: string[] = [];

  for (const cert of certs) {
    if (isSelfSigned(cert)) {
      if (root) {
        log.push(`⚠️  Multiple self-signed certs found, using first as root`);
        nonRoots.push(cert);
      } else {
        root = cert;
        log.push(`🔐 Root detected: ${getCN(cert)} (self-signed)`);
      }
    } else {
      nonRoots.push(cert);
    }
  }

  return { root, nonRoots, log };
};

/** Result of leaf detection */
interface LeafDetectionResult {
  allLeafCandidates: forge.pki.Certificate[];
  potentialIntermediates: forge.pki.Certificate[];
  log: string[];
}

/**
 * Detect leaf certificates (not issuer of any other cert).
 */
const detectLeaves = (
  nonRoots: forge.pki.Certificate[],
  allAKIs: Set<string>
): LeafDetectionResult => {
  const allLeafCandidates: forge.pki.Certificate[] = [];
  const potentialIntermediates: forge.pki.Certificate[] = [];
  const log: string[] = [];

  for (const cert of nonRoots) {
    const ski = extractSKI(cert);
    const isIssuer = ski && allAKIs.has(ski);

    if (!isIssuer) {
      allLeafCandidates.push(cert);
      log.push(`📄 Leaf candidate: ${getCN(cert)} (not issuer of any cert)`);
    } else {
      potentialIntermediates.push(cert);
    }
  }

  return { allLeafCandidates, potentialIntermediates, log };
};

/**
 * Classify intermediate certificates.
 */
const classifyIntermediates = (
  potentialIntermediates: forge.pki.Certificate[],
  allSKIs: Map<string, forge.pki.Certificate>
): { intermediates: forge.pki.Certificate[]; log: string[] } => {
  const intermediates: forge.pki.Certificate[] = [];
  const log: string[] = [];

  for (const cert of potentialIntermediates) {
    const aki = extractAKI(cert);
    const hasKnownIssuer = aki && allSKIs.has(aki);
    const logSuffix = hasKnownIssuer || isSelfSigned(cert) ? '' : ' (unverified)';

    intermediates.push(cert);
    log.push(`📋 Intermediate detected${logSuffix}: ${getCN(cert)}`);
  }

  return { intermediates, log };
};

/**
 * Automatically detect roles (leaf, intermediates, root) from a set of certificates.
 * Uses AKI/SKI analysis to determine which cert is which.
 *
 * Detection logic:
 * - Root: Self-signed certificate (subject == issuer)
 * - Leaf: Certificate whose SKI is not referenced by any other cert's AKI
 * - Intermediates: Everything else that forms part of the chain
 *
 * @param certs Array of certificates to analyze
 * @returns DetectedChainRoles with classified certificates
 */
export const detectChainRoles = (certs: forge.pki.Certificate[]): DetectedChainRoles => {
  const detectionLog: string[] = [];

  // Step 1: Collect SKI/AKI data
  const { allSKIs, allAKIs } = collectSkiAki(certs);

  // Step 2: Detect root
  const rootResult = detectRoot(certs);
  detectionLog.push(...rootResult.log);

  // Step 3: Detect leaves
  const leafResult = detectLeaves(rootResult.nonRoots, allAKIs);
  detectionLog.push(...leafResult.log);

  // Step 4: Classify intermediates
  const intResult = classifyIntermediates(leafResult.potentialIntermediates, allSKIs);
  detectionLog.push(...intResult.log);

  // Pick the first leaf (or null if none)
  const leaf = leafResult.allLeafCandidates[0] ?? null;

  return {
    leaf,
    allLeafCandidates: leafResult.allLeafCandidates,
    intermediates: intResult.intermediates,
    root: rootResult.root,
    unclassified: [],
    detectionLog,
  };
};

/**
 * Result of buildAutoChain operation.
 */
export interface AutoChainResult {
  /** The sorted certificate chain, or null if failed */
  chain: forge.pki.Certificate[] | null;
  /** Human-readable log of the operation */
  log: string[];
  /** Whether multiple leaf candidates were detected */
  multipleLeafs: boolean;
  /** All leaf candidates (for error reporting) */
  leafCandidates: forge.pki.Certificate[];
}

/**
 * Build a complete sorted chain from detected roles.
 * Combines detectChainRoles + sortChainByAKI for full auto mode.
 *
 * @param certs Array of certificates in any order
 * @returns AutoChainResult with chain, log, and error info
 */
export const buildAutoChain = (certs: forge.pki.Certificate[]): AutoChainResult => {
  const roles = detectChainRoles(certs);
  const log = [...roles.detectionLog];

  // Check for multiple leaf candidates - this is ambiguous, refuse to build
  if (roles.allLeafCandidates.length > 1) {
    log.push(
      Status.error(
        `Multiple leaf certificates detected (${roles.allLeafCandidates.length} candidates)`
      )
    );
    log.push(`   Cannot auto-build bundle from multiple chains.`);
    return {
      chain: null,
      log,
      multipleLeafs: true,
      leafCandidates: roles.allLeafCandidates,
    };
  }

  if (!roles.leaf) {
    log.push(Status.error('Could not detect leaf certificate'));
    return {
      chain: null,
      log,
      multipleLeafs: false,
      leafCandidates: [],
    };
  }

  // Combine intermediates and root for sorting
  const others = [...roles.intermediates];
  if (roles.root) {
    others.push(roles.root);
  }

  // Sort by AKI/SKI
  const sortResult = sortChainByAKI(roles.leaf, others);
  log.push(...sortResult.reorderLog);

  if (sortResult.orphans.length > 0) {
    log.push(`⚠️  ${sortResult.orphans.length} orphan(s) excluded from chain`);
  }

  return {
    chain: sortResult.sorted,
    log,
    multipleLeafs: false,
    leafCandidates: roles.allLeafCandidates,
  };
};
