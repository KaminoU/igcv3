/**
 * Types and interfaces for the inspect command module.
 * @module commands/inspect/types
 */

import * as x509 from '@peculiar/x509';
import { KeyObject, X509Certificate } from 'crypto';
import forge from 'node-forge';

// ─────────────────────────────────────────────────────────────────────────────
// CLI Options
// ─────────────────────────────────────────────────────────────────────────────

/**
 * CLI options for the inspect command.
 * Controls what information to display and output format.
 */
export interface InspectOptions {
  /** Path to private key for key-pair verification */
  key?: string;
  /** Output format for conversion (pem, der) */
  format?: string;
  /** Output file path for conversion */
  out?: string;
  /** Display validity dates only */
  dates?: boolean;
  /** Display subject DN only */
  subject?: boolean;
  /** Display issuer DN only */
  issuer?: boolean;
  /** Display serial number only */
  serial?: boolean;
  /** Serial number display format */
  serialFormat?: SerialFormat;
  /** Display RSA modulus (for key matching) */
  modulus?: boolean;
  /** Display SHA-1/SHA-256 fingerprints */
  fingerprint?: boolean;
  /** Extract and display public key */
  pubkey?: boolean;
  /** Validate certificate chain (AKI/SKI) */
  chain?: boolean;
  /** Display OpenSSL-style raw dump */
  raw?: boolean;
  /** Output as JSON (for scripting) */
  json?: boolean;
  /** Output only true/false for key match verification (requires --key) */
  matchOnly?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// State Management
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Detected file type for inspection.
 * - cert: RSA certificate (node-forge)
 * - csr: RSA CSR (node-forge)
 * - native-cert: ECDSA/Ed25519 certificate (Node crypto)
 * - native-csr: ECDSA/Ed25519 CSR (@peculiar/x509)
 */
export type FileType = 'cert' | 'csr' | 'native-cert' | 'native-csr' | null;

/** File encoding format */
export type FileFormat = 'PEM' | 'DER';

/** Serial number display format */
export type SerialFormat = 'hex' | 'colon';

/**
 * Runtime state for the inspect command.
 * Holds parsed certificate/CSR objects and related data.
 */
export interface InspectState {
  /** Path to the file being inspected */
  filePath: string;
  /** Detected file type */
  fileType: FileType;
  /** Detected file encoding */
  fileFormat?: FileFormat;
  /** Parsed RSA certificate (node-forge) */
  certObj?: forge.pki.Certificate;
  /** Array of certificates if file is a bundle */
  certChain?: forge.pki.Certificate[];
  /** Parsed RSA CSR (node-forge) */
  csrObj?: forge.pki.CertificateSigningRequest;
  /** Parsed ECDSA/Ed25519 certificate (Node crypto) */
  nativeCert?: X509Certificate;
  /** Parsed ECDSA/Ed25519 CSR (@peculiar/x509) */
  nativeCsr?: x509.Pkcs10CertificateRequest;
  /** Path to loaded private key */
  keyPath?: string;
  /**
   * Parsed RSA private key (node-forge)
   * @deprecated Use nativePrivateKey instead - kept for backward compatibility
   */
  keyObj?: forge.pki.PrivateKey;
  /** Native crypto private key (supports RSA, ECDSA, Ed25519) */
  nativePrivateKey?: KeyObject;
  /** Result of key-pair verification */
  keyMatch?: boolean;
  /** Serial number display format */
  serialFormat?: SerialFormat;
}

// ─────────────────────────────────────────────────────────────────────────────
// Inquirer Answers
// ─────────────────────────────────────────────────────────────────────────────

/** Inquirer answer for action selection */
export interface ActionAnswer {
  /** Selected action value */
  action: string;
}

/** Inquirer answer for format selection */
export interface FormatAnswer {
  /** Selected format value */
  format: string;
}

/** Inquirer answer for output path */
export interface OutputAnswer {
  /** User-provided output path */
  outputPath: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Node-Forge Extended Types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Extended extension interface for node-forge.
 * Provides additional fields not in base type definitions.
 */
export interface ForgeExtension {
  /** Extension name (e.g., "subjectAltName") */
  name?: string;
  /** Extension OID */
  id?: string;
  /** Subject Alternative Names array */
  altNames?: Array<{ type: number; value: string }>;
  /** Nested extensions (for extensionRequest) */
  extensions?: ForgeExtension[];
  /** Key identifier hex string */
  keyIdentifier?: string;
}

/** Subject Key Identifier extension */
export interface SkiExtension {
  /** Extension name */
  name: string;
  /** SKI value as hex string */
  subjectKeyIdentifier?: string;
}

/**
 * Extended CSR interface to access extensions.
 * Fixes missing type definition in node-forge.
 */
export interface CsrWithExtensions {
  /** Get CSR attribute by name */
  getAttribute(options: { name: string }): { extensions?: ForgeExtension[] } | undefined;
}

// ─────────────────────────────────────────────────────────────────────────────
// Display Types
// ─────────────────────────────────────────────────────────────────────────────

/** Distinguished Name attribute for display */
export interface DNAttribute {
  /** Full attribute name (e.g., "commonName") */
  name?: string;
  /** Short attribute name (e.g., "CN") */
  shortName?: string;
  /** Attribute value */
  value?: unknown;
}
