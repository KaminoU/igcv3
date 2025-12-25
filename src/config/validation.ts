/**
 * Zod validation schemas for igcv3 configuration files.
 * These schemas validate the structure of igcv3.conf.yml.
 * @module config/validation
 */

import { z } from 'zod';

// ─────────────────────────────────────────────────────────────────────────────
// PKI Schemas
// ─────────────────────────────────────────────────────────────────────────────

/** Schema for PKI default subject fields */
export const ConfigPkiDefaultsSchema = z.object({
  countryName: z.string(),
  stateOrProvinceName: z.string(),
  localityName: z.string(),
  organizationName: z.string(),
  organizationalUnitName: z.string().optional(),
  validityDays: z.number().int().positive(),
  preset: z.string().optional(),
});

/** RSA key configuration schema (algo: 'rsa', size: 2048|4096) */
export const ConfigPkiKeysRsaSchema = z.object({
  algo: z.literal('rsa'),
  size: z.union([z.literal(2048), z.literal(4096)]),
  encoding: z.union([z.literal('pem'), z.literal('der')]),
});

/** ECDSA key configuration schema (algo: 'ecdsa', curve: P-256|P-384|P-521) */
export const ConfigPkiKeysEcdsaSchema = z.object({
  algo: z.literal('ecdsa'),
  curve: z.union([z.literal('P-256'), z.literal('P-384'), z.literal('P-521')]),
  encoding: z.union([z.literal('pem'), z.literal('der')]),
});

/** Ed25519 key configuration schema (algo: 'ed25519') */
export const ConfigPkiKeysEd25519Schema = z.object({
  algo: z.literal('ed25519'),
  encoding: z.union([z.literal('pem'), z.literal('der')]),
});

/** Discriminated union schema for all key algorithms (discriminant: 'algo') */
export const ConfigPkiKeysSchema = z.discriminatedUnion('algo', [
  ConfigPkiKeysRsaSchema,
  ConfigPkiKeysEcdsaSchema,
  ConfigPkiKeysEd25519Schema,
]);

/** CSR generation options schema */
export const ConfigPkiCsrSchema = z.object({
  signature: z.union([z.literal('sha256'), z.literal('sha384'), z.literal('sha512')]),
  encoding: z.union([z.literal('pem'), z.literal('der')]),
});

/** Complete PKI configuration section schema */
export const ConfigPkiSchema = z.object({
  defaults: ConfigPkiDefaultsSchema,
  keys: ConfigPkiKeysSchema,
  csr: ConfigPkiCsrSchema,
  interactive: z.boolean().default(true),
  sanitizeName: z.boolean().optional(),
  mergePresets: z.boolean().default(true),
});

// ─────────────────────────────────────────────────────────────────────────────
// Storage Schemas
// ─────────────────────────────────────────────────────────────────────────────

/** Output and archive directory paths schema */
export const ConfigStoragePathsSchema = z.object({
  output: z.string(),
  archive: z.string(),
  allowedOutputDirs: z.array(z.string()),
});

/** Filename generation settings schema */
export const ConfigStorageFilenameSchema = z.object({
  format: z.string(),
  timestampFormat: z.string(),
});

/** File conflict resolution schema */
export const ConfigStorageConflictSchema = z.object({
  strategy: z.union([z.literal('archive'), z.literal('overwrite'), z.literal('error')]),
  archiveFormat: z.string(),
});

/** Complete storage configuration section schema */
export const ConfigStorageSchema = z.object({
  paths: ConfigStoragePathsSchema,
  filename: ConfigStorageFilenameSchema,
  conflict: ConfigStorageConflictSchema,
});

// ─────────────────────────────────────────────────────────────────────────────
// Limits Schema
// ─────────────────────────────────────────────────────────────────────────────

/** Security and performance limits schema */
export const ConfigLimitsSchema = z.object({
  maxCertDownloadBytes: z.number().int().positive(),
  tlsConnectTimeoutMs: z.number().int().positive(),
  maxChainDepth: z.number().int().min(0),
  aiaStopOnRepeatedUrl: z.boolean(),
});

// ─────────────────────────────────────────────────────────────────────────────
// Presets Schema
// ─────────────────────────────────────────────────────────────────────────────

/** Preset configuration schema for quick CSR generation profiles */
export const ConfigPresetSchema = z.object({
  description: z.string(),
  organizationalUnitName: z.union([z.string(), z.array(z.string())]).optional(),
  validityDays: z.number().int().positive().optional(),
  extensions: z
    .object({
      serverAuth: z.boolean().optional(),
      clientAuth: z.boolean().optional(),
    })
    .optional(),
  variables: z
    .record(
      z.string(),
      z.object({
        type: z.union([z.literal('input'), z.literal('list')]),
        message: z.string(),
        validate: z.string().optional(),
        choices: z.array(z.string()).optional(),
        default: z.string().optional(),
      })
    )
    .optional(),
  subjectAltName: z
    .object({
      templates: z.array(z.string()),
    })
    .optional(),
  countryName: z.string().optional(),
  organizationName: z.string().optional(),
  sanitizeName: z.boolean().optional(),
  keys: z
    .object({
      algo: z.union([z.literal('rsa'), z.literal('ecdsa'), z.literal('ed25519')]),
      size: z.union([z.literal(2048), z.literal(4096)]).optional(),
      curve: z.union([z.literal('P-256'), z.literal('P-384'), z.literal('P-521')]).optional(),
    })
    .optional(),
});

// ─────────────────────────────────────────────────────────────────────────────
// Logging & UI Schemas
// ─────────────────────────────────────────────────────────────────────────────

/** Logger configuration schema */
export const ConfigLoggingSchema = z.object({
  level: z.union([
    z.literal('debug'),
    z.literal('info'),
    z.literal('warn'),
    z.literal('error'),
    z.literal('silent'),
  ]),
  showIcons: z.boolean(),
  showTimestamp: z.boolean(),
  timestampFormat: z.string(),
  showPid: z.boolean(),
  colors: z
    .object({
      debug: z.string().optional(),
      info: z.string().optional(),
      warn: z.string().optional(),
      error: z.string().optional(),
      success: z.string().optional(),
    })
    .optional(),
  icons: z
    .object({
      debug: z.string().optional(),
      info: z.string().optional(),
      warn: z.string().optional(),
      error: z.string().optional(),
      success: z.string().optional(),
    })
    .optional(),
});

/** Terminal UI options schema */
export const ConfigUiSchema = z.object({
  clearOnBanner: z.boolean().default(true),
  showBanner: z.boolean().default(true),
  serialFormat: z.union([z.literal('hex'), z.literal('colon')]).default('colon'),
});

// ─────────────────────────────────────────────────────────────────────────────
// Root Schema
// ─────────────────────────────────────────────────────────────────────────────

/** Complete application configuration schema (root of igcv3.conf.yml) */
export const AppConfigSchema = z.object({
  logging: ConfigLoggingSchema,
  ui: ConfigUiSchema.optional(),
  limits: ConfigLimitsSchema.optional(),
  pki: ConfigPkiSchema,
  storage: ConfigStorageSchema,
  presets: z.record(z.string(), ConfigPresetSchema),
});
