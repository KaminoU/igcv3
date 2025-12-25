/**
 * Manifest processing for batch certificate generation.
 * @module generate/manifest
 */

import path from 'path';
import yaml from 'js-yaml';
import { z } from 'zod';
import { AppConfig, ConfigPreset } from '../../config/schema';
import { fileExists, readTextFile } from '../../utils/file';
import { logger } from '../../utils/logger';
import { GenerateOptions, ManifestItem } from './types';

const ManifestItemSchema = z
  .object({
    cn: z.string().min(1, 'cn is required'),
    preset: z.string().optional(),
    output: z
      .object({
        dir: z.string().optional(),
        filename: z.string().optional(),
        csr: z.string().optional(),
        key: z.string().optional(),
      })
      .strict()
      .optional(),
    countryName: z.string().optional(),
    stateOrProvinceName: z.string().optional(),
    localityName: z.string().optional(),
    organizationName: z.string().optional(),
    organizationalUnitName: z.union([z.string(), z.array(z.string())]).optional(),
    emailAddress: z.string().optional(),
    validityDays: z.number().optional(),
    subjectAltName: z.array(z.string()).optional(),
    key: z
      .union([
        z
          .object({
            algo: z.literal('rsa'),
            size: z.union([z.literal(2048), z.literal(4096)]),
          })
          .strict(),
        z
          .object({
            algo: z.literal('ecdsa'),
            curve: z.union([z.literal('P-256'), z.literal('P-384'), z.literal('P-521')]),
          })
          .strict(),
        z
          .object({
            algo: z.literal('ed25519'),
          })
          .strict(),
      ])
      .optional(),
    vars: z.record(z.string()).optional(),
  })
  .passthrough();

const ManifestSchema = z.array(ManifestItemSchema);

const formatManifestErrors = (errors: z.ZodIssue[]): string => {
  return errors
    .map((issue) => {
      const pathLabel = issue.path.length ? issue.path.join('.') : 'root';
      return `${pathLabel}: ${issue.message}`;
    })
    .join('; ');
};

// ─────────────────────────────────────────────────────────────────────────────
// Manifest Item Processing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Process a single item from the manifest.
 * Converts manifest item to GenerateOptions and resolves preset.
 */
export const processManifestItem = async (
  item: ManifestItem,
  options: GenerateOptions,
  config: AppConfig,
  generateAndSave: (
    options: GenerateOptions,
    config: AppConfig,
    presetName: string,
    preset: ConfigPreset
  ) => Promise<void>
): Promise<void> => {
  // 1. Construct Options
  // Handle manifest output.filename by converting to full file path in --out
  let outPath = item.output?.dir || options.out;
  if (item.output?.filename && outPath) {
    // Combine dir + filename to create a file path that resolveOutputPaths will detect
    outPath = path.join(outPath, `${item.output.filename}.csr`);
  } else if (item.output?.filename) {
    // No dir specified, use filename with .csr extension
    outPath = `${item.output.filename}.csr`;
  }

  const itemOptions: GenerateOptions = {
    ...options, // Inherit CLI flags (like --force, --silent)
    cn: item.cn,
    preset: item.preset,
    // Map manual fields to options so resolveSubject picks them up
    countryName: item.countryName,
    stateOrProvinceName: item.stateOrProvinceName,
    localityName: item.localityName,
    organizationName: item.organizationName,
    organizationalUnitName: item.organizationalUnitName,
    emailAddress: item.emailAddress,
    // Output overrides
    out: outPath,
    csrFile: item.output?.csr,
    keyFile: item.output?.key,
    // Vars
    ...item.vars,
  };

  // 2. Construct/Resolve Preset
  const presetName = item.preset || 'manual';
  let preset: ConfigPreset;

  if (item.preset) {
    const foundPreset = config.presets?.[item.preset];
    if (!foundPreset) {
      throw new Error(`Preset '${item.preset}' not found in configuration.`);
    }
    // Clone the preset to avoid mutating the global config
    preset = { ...foundPreset };
  } else {
    // Manual mode: Start with empty preset
    preset = {
      description: 'Manual configuration from manifest',
    };
  }

  // Apply Manual Overrides to Preset
  if (item.validityDays) preset.validityDays = item.validityDays;
  if (item.subjectAltName) {
    preset.subjectAltName = { templates: item.subjectAltName };
  }
  if (item.organizationalUnitName) preset.organizationalUnitName = item.organizationalUnitName;

  // 3. Handle Key Config Overrides
  let runConfig = config;
  if (item.key) {
    // Create a shallow copy of config and deep copy of pki.keys
    // Build the keys config based on algorithm type
    let keysOverride: AppConfig['pki']['keys'];

    if (item.key.algo === 'rsa') {
      keysOverride = {
        algo: 'rsa',
        size: item.key.size,
        encoding: config.pki.keys.encoding,
      };
    } else if (item.key.algo === 'ecdsa') {
      keysOverride = {
        algo: 'ecdsa',
        curve: item.key.curve,
        encoding: config.pki.keys.encoding,
      };
    } else {
      // ed25519
      keysOverride = {
        algo: 'ed25519',
        encoding: config.pki.keys.encoding,
      };
    }

    runConfig = {
      ...config,
      pki: {
        ...config.pki,
        keys: keysOverride,
      },
    };
  }

  // 4. Execute
  await generateAndSave(itemOptions, runConfig, presetName, preset);
};

// ─────────────────────────────────────────────────────────────────────────────
// Manifest File Processing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Process a manifest file to generate multiple certificates.
 */
export const processManifest = async (
  manifestPath: string,
  options: GenerateOptions,
  config: AppConfig,
  generateAndSave: (
    options: GenerateOptions,
    config: AppConfig,
    presetName: string,
    preset: ConfigPreset
  ) => Promise<void>
): Promise<void> => {
  const absPath = path.resolve(manifestPath);
  if (!fileExists(absPath)) {
    throw new Error(`Manifest file not found: ${absPath}`);
  }

  const content = readTextFile(absPath);
  const parsed = ManifestSchema.safeParse(yaml.load(content));
  if (!parsed.success) {
    throw new Error(`Invalid manifest file: ${formatManifestErrors(parsed.error.issues)}`);
  }
  const items: ManifestItem[] = parsed.data;

  logger.info(`Found ${items.length} items in manifest.`);

  let failureCount = 0;

  for (const [index, item] of items.entries()) {
    logger.info(`\n--- Processing Item ${index + 1}/${items.length}: ${item.cn} ---`);

    try {
      await processManifestItem(item, options, config, generateAndSave);
    } catch (error: unknown) {
      logger.error(`Failed to generate certificate for ${item.cn}`, error);
      failureCount++;
    }
  }

  if (failureCount > 0) {
    logger.warn(`\nManifest processing completed with ${failureCount} errors.`);
  } else {
    logger.success('\nAll manifest items processed successfully!');
  }
};
