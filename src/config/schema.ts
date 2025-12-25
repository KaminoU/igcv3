/**
 * Configuration schema types for igcv3.
 * Defines the structure of igcv3.conf.yml configuration file.
 *
 * Configuration is loaded via cascade (highest priority last):
 * 1. Internal defaults (hardcoded in defaults.ts)
 * 2. System config (/etc/igcv3/igcv3.conf.yml - Linux/macOS only)
 * 3. User config (~/.config/igcv3/igcv3.conf.yml)
 * 4. Local config (./igcv3.conf.yml in current directory)
 * 5. Custom config (--config CLI option)
 *
 * Each layer overrides values from previous layers via deep merge.
 *
 * @module config/schema
 */

// ─────────────────────────────────────────────────────────────────────────────
// PKI Configuration
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Default values for certificate subject fields.
 * These are used when generating CSRs if not overridden by preset or CLI.
 */
export interface ConfigPkiDefaults {
  /** Two-letter country code (ISO 3166-1 alpha-2) */
  countryName: string;
  /** State or province name */
  stateOrProvinceName: string;
  /** City or locality name */
  localityName: string;
  /** Organization name */
  organizationName: string;
  /** Organizational unit name (optional) */
  organizationalUnitName?: string;
  /** Certificate validity period in days */
  validityDays: number;
  /** Default preset to use if none specified */
  preset?: string;
}

/**
 * RSA key algorithm configuration.
 * @example { algo: 'rsa', size: 2048, encoding: 'pem' }
 */
export interface ConfigPkiKeysRsa {
  /** Algorithm discriminator */
  algo: 'rsa';
  /** Key size in bits */
  size: 2048 | 4096;
  /** Output encoding format */
  encoding: 'pem' | 'der';
}

/**
 * ECDSA key algorithm configuration.
 * @example { algo: 'ecdsa', curve: 'P-256', encoding: 'pem' }
 */
export interface ConfigPkiKeysEcdsa {
  /** Algorithm discriminator */
  algo: 'ecdsa';
  /** Elliptic curve to use */
  curve: 'P-256' | 'P-384' | 'P-521';
  /** Output encoding format */
  encoding: 'pem' | 'der';
}

/**
 * Ed25519 key algorithm configuration.
 * @example { algo: 'ed25519', encoding: 'pem' }
 */
export interface ConfigPkiKeysEd25519 {
  /** Algorithm discriminator */
  algo: 'ed25519';
  /** Output encoding format */
  encoding: 'pem' | 'der';
}

/**
 * Union type for all supported key algorithms.
 * Uses discriminated union pattern on 'algo' field.
 */
export type ConfigPkiKeys = ConfigPkiKeysRsa | ConfigPkiKeysEcdsa | ConfigPkiKeysEd25519;

/** CSR generation options */
export interface ConfigPkiCsr {
  /** Signature hash algorithm */
  signature: 'sha256' | 'sha384' | 'sha512';
  /** Output encoding format */
  encoding: 'pem' | 'der';
}

/** Complete PKI configuration section */
export interface ConfigPki {
  /** Default subject field values */
  defaults: ConfigPkiDefaults;
  /** Key generation settings */
  keys: ConfigPkiKeys;
  /** CSR generation settings */
  csr: ConfigPkiCsr;
  /** Enable interactive prompts for missing values */
  interactive?: boolean;
  /** Sanitize CN for use in filenames (replace special chars) */
  sanitizeName?: boolean;
  /** Merge preset values with defaults (vs. replace) */
  mergePresets?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Storage Configuration
// ─────────────────────────────────────────────────────────────────────────────

/** Output and archive directory paths */
export interface ConfigStoragePaths {
  /** Default output directory for generated files */
  output: string;
  /** Directory for archived/backup files */
  archive: string;
  /** Allowed output directories (strict allowlist) */
  allowedOutputDirs: string[];
}

/** Filename generation settings */
export interface ConfigStorageFilename {
  /** Filename template with placeholders (e.g., "{{CN}}.{{EXT}}") */
  format: string;
  /** Timestamp format for filenames (date-fns format) */
  timestampFormat: string;
}

/** File conflict resolution settings */
export interface ConfigStorageConflict {
  /** Strategy when output file exists: archive, overwrite, or error */
  strategy: 'archive' | 'overwrite' | 'error';
  /** Archive filename format with placeholders */
  archiveFormat: string;
}

/** Complete storage configuration section */
export interface ConfigStorage {
  /** Directory paths */
  paths: ConfigStoragePaths;
  /** Filename generation */
  filename: ConfigStorageFilename;
  /** Conflict resolution */
  conflict: ConfigStorageConflict;
}

// ─────────────────────────────────────────────────────────────────────────────
// Limits Configuration
// ─────────────────────────────────────────────────────────────────────────────

/** Security and performance limits */
export interface ConfigLimits {
  /** Maximum size for downloaded certificates (bytes) */
  maxCertDownloadBytes: number;
  /** TLS connection timeout (milliseconds) */
  tlsConnectTimeoutMs: number;
  /** Maximum certificate chain depth to follow */
  maxChainDepth: number;
  /** Stop AIA chain fetching on repeated URL (loop detection) */
  aiaStopOnRepeatedUrl: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Presets Configuration
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Preset configuration for quick CSR generation.
 * Presets bundle common settings for specific use cases (web, vpn, mTLS, etc.).
 */
export interface ConfigPreset {
  /** Human-readable description of the preset */
  description: string;
  /** Organizational unit(s) to include in subject */
  organizationalUnitName?: string | string[];
  /** Certificate validity period override */
  validityDays?: number;
  /** X.509 extension flags */
  extensions?: {
    /** Include TLS Web Server Authentication EKU */
    serverAuth?: boolean;
    /** Include TLS Web Client Authentication EKU */
    clientAuth?: boolean;
  };
  /** Interactive variables for dynamic presets */
  variables?: Record<
    string,
    {
      /** Prompt type: text input or selection list */
      type: 'input' | 'list';
      /** Prompt message shown to user */
      message: string;
      /** Validation regex pattern */
      validate?: string;
      /** Choices for list type */
      choices?: string[];
      /** Default value */
      default?: string;
    }
  >;
  /** Subject Alternative Name templates */
  subjectAltName?: {
    /** SAN templates with variable placeholders */
    templates: string[];
  };
  /** Override default country code */
  countryName?: string;
  /** Override default organization name */
  organizationName?: string;
  /** Override filename sanitization behavior */
  sanitizeName?: boolean;
  /** Key algorithm override for this preset */
  keys?: {
    /** Algorithm type */
    algo: 'rsa' | 'ecdsa' | 'ed25519';
    /** RSA key size (only for rsa) */
    size?: 2048 | 4096;
    /** ECDSA curve (only for ecdsa) */
    curve?: 'P-256' | 'P-384' | 'P-521';
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Logging Configuration
// ─────────────────────────────────────────────────────────────────────────────

/** Logger configuration options */
export interface ConfigLogging {
  /** Minimum log level to display */
  level: 'debug' | 'info' | 'warn' | 'error' | 'silent';
  /** Show icons before log messages */
  showIcons: boolean;
  /** Show timestamp in log messages */
  showTimestamp: boolean;
  /** Timestamp format (date-fns format) */
  timestampFormat: string;
  /** Show process ID in log messages */
  showPid: boolean;
  /** Custom colors for log levels (chalk color names) */
  colors?: {
    debug?: string;
    info?: string;
    warn?: string;
    error?: string;
    success?: string;
  };
  /** Custom icons for log levels */
  icons?: {
    debug?: string;
    info?: string;
    warn?: string;
    error?: string;
    success?: string;
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// UI Configuration
// ─────────────────────────────────────────────────────────────────────────────

/** Terminal UI options */
export interface ConfigUi {
  /** Clear terminal before showing banner */
  clearOnBanner: boolean;
  /** Show ASCII art banner on startup */
  showBanner: boolean;
  /** Serial number display format for inspect output */
  serialFormat?: 'hex' | 'colon';
}

// ─────────────────────────────────────────────────────────────────────────────
// Root Configuration
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Complete application configuration.
 * This is the root type for igcv3.conf.yml files.
 */
export interface AppConfig {
  /** Logging settings */
  logging: ConfigLogging;
  /** Terminal UI settings */
  ui?: ConfigUi;
  /** Security and performance limits */
  limits: ConfigLimits;
  /** PKI/certificate generation settings */
  pki: ConfigPki;
  /** File storage settings */
  storage: ConfigStorage;
  /** Named presets for quick CSR generation */
  presets: Record<string, ConfigPreset>;
}
