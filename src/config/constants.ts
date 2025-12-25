/**
 * Application constants for configuration paths and X.509 identifiers.
 * @module config/constants
 */

import path from 'path';

// ─────────────────────────────────────────────────────────────────────────────
// Configuration Paths
// ─────────────────────────────────────────────────────────────────────────────

/** Main configuration filename */
export const CONFIG_FILENAME = 'igcv3.conf.yml';

/** Batch manifest template filename */
export const MANIFEST_TEMPLATE_FILENAME = 'manifest.template.yml';

/** Certificate chain configuration filename */
export const CHAIN_CONFIG_FILENAME = 'chain.conf.yml';

/**
 * Path to internal (bundled) configuration file.
 * Located relative to compiled output in dist/config/.
 */
export const INTERNAL_CONFIG_PATH = path.join(__dirname, CONFIG_FILENAME);

/** Path to internal manifest template */
export const INTERNAL_MANIFEST_PATH = path.join(__dirname, MANIFEST_TEMPLATE_FILENAME);

/** Path to internal chain configuration template */
export const INTERNAL_CHAIN_CONFIG_PATH = path.join(__dirname, CHAIN_CONFIG_FILENAME);

/** System-wide configuration path (Linux/macOS) */
export const SYSTEM_CONFIG_PATH = path.join('/etc', 'igcv3', CONFIG_FILENAME);

// ─────────────────────────────────────────────────────────────────────────────
// X.509 OIDs
// ─────────────────────────────────────────────────────────────────────────────

/** OID for Authority Information Access extension */
export const OID_AIA = '1.3.6.1.5.5.7.1.1';
/** OID for CA Issuers access method within AIA */
export const OID_CA_ISSUERS = '1.3.6.1.5.5.7.48.2';

// ─────────────────────────────────────────────────────────────────────────────
// Subject Alternative Name (SAN) Types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Subject Alternative Name (SAN) type identifiers (RFC 5280).
 * Used in X.509 certificate extensions to specify alternative identifiers for a certificate subject.
 */
export const SAN_TYPE = {
  /** rfc822Name - Email address */
  EMAIL: 1,
  /** dNSName - DNS hostname */
  DNS: 2,
  /** uniformResourceIdentifier - URI */
  URI: 6,
  /** iPAddress - IP address (v4 or v6) */
  IP: 7,
} as const;

export type SanType = (typeof SAN_TYPE)[keyof typeof SAN_TYPE];

// ─────────────────────────────────────────────────────────────────────────────
// Resource Limits (OOM / DoS Protection)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Hard-coded resource limits to prevent OOM and DoS attacks.
 * These limits cannot be overridden by configuration.
 */
export const RESOURCE_LIMITS = {
  /** Maximum size for certificate bundles (10MB) */
  MAX_BUNDLE_SIZE: 10 * 1024 * 1024,
  /** Maximum total size for chain downloads (10MB) */
  MAX_CHAIN_DOWNLOAD_SIZE: 10 * 1024 * 1024,
  /** Maximum certificate chain depth */
  MAX_CHAIN_DEPTH: 100,
  /** Maximum time for chain reconstruction (30s) */
  CHAIN_TIMEOUT_MS: 30000,
  /** Maximum input length for regex testing (ReDoS protection) */
  MAX_REGEX_INPUT_LENGTH: 1000,
} as const;
