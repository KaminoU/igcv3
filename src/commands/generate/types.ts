/**
 * Type definitions for the generate command.
 * @module commands/generate/types
 */

// ─────────────────────────────────────────────────────────────────────────────
// CLI Options
// ─────────────────────────────────────────────────────────────────────────────

/**
 * CLI options for the generate command.
 * Supports both interactive and scripted usage.
 */
export interface GenerateOptions {
  /** Preset name to use for CSR generation */
  preset?: string;
  /** Common Name (CN) for the certificate subject */
  cn?: string;
  /** Output directory or file path */
  out?: string;
  /** Force overwrite existing files */
  force?: boolean;
  /** Path to existing private key (for renewal) */
  key?: string;
  /** Template variables in KEY=value format */
  vars?: string[];
  /** Path to batch manifest file */
  manifest?: string;
  /** CSR output filename override (manifest only) */
  csrFile?: string;
  /** Key output filename override (manifest only) */
  keyFile?: string;
  /** @internal Base filename extracted from --out if file path */
  _baseName?: string;
  /** Dynamic fields from manifest or CLI (index signature) */
  [key: string]: unknown;
}

// ─────────────────────────────────────────────────────────────────────────────
// Manifest Schema
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Single item in a batch manifest file.
 * Defines one CSR to generate with its configuration.
 */
export interface ManifestItem {
  /** Common Name (required) */
  cn: string;
  /** Preset to use for this item */
  preset?: string;
  /** Output path configuration */
  output?: {
    /** Output directory */
    dir?: string;
    /** Base filename (without extension) */
    filename?: string;
    /** CSR filename override */
    csr?: string;
    /** Key filename override */
    key?: string;
  };
  /** Two-letter country code override */
  countryName?: string;
  /** State/province override */
  stateOrProvinceName?: string;
  /** City/locality override */
  localityName?: string;
  /** Organization override */
  organizationName?: string;
  /** Organizational unit(s) override */
  organizationalUnitName?: string | string[];
  /** Email address for subject */
  emailAddress?: string;
  /** Validity period override */
  validityDays?: number;
  /** Subject Alternative Names */
  subjectAltName?: string[];
  /** Key algorithm override */
  key?:
    | { algo: 'rsa'; size: 2048 | 4096 }
    | { algo: 'ecdsa'; curve: 'P-256' | 'P-384' | 'P-521' }
    | { algo: 'ed25519' };
  /** Template variable values */
  vars?: Record<string, string>;
}
