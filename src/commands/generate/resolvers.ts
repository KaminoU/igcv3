/**
 * Resolution utilities for generate command.
 * Handles subject, extensions, filename, preset, keypair, and output path resolution.
 * @module generate/resolvers
 */

import { format } from 'date-fns';
import fs from 'fs/promises';
import forge from 'node-forge';
import ora from 'ora';
import path from 'path';
import { AppConfig, ConfigPkiDefaults, ConfigPreset, ConfigStorage } from '../../config/schema';
import type { CsrSubject, GeneratedKeyPair, PkiService } from '../../services/pki.service';
import { ALL_PKI_EXTENSIONS, ensureDirAsync, fileExistsAsync } from '../../utils/file';
import { logger } from '../../utils/logger';
import { assertAllowedOutputPath, ensureAllowedOutputDirs } from '../../utils/output-path';
import { getPathModule } from '../../utils/path-utils';
import { PromptUtils } from '../../utils/prompts';
import { GenerateOptions } from './types';

// ─────────────────────────────────────────────────────────────────────────────
// Variable Substitution
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Replace {{VARIABLE}} placeholders in a template string.
 * @param template - String containing {{VAR}} placeholders
 * @param variables - Object mapping variable names to values
 * @returns Template with variables substituted
 */
const substituteVariables = (template: string, variables: Record<string, string>): string => {
  return template.replace(/{{([a-zA-Z0-9_]+)}}/g, (_, key) => variables[key] || '');
};

const buildVariableMap = (options: GenerateOptions): Record<string, string> => {
  const variables: Record<string, string> = {};
  for (const [key, value] of Object.entries(options)) {
    if (typeof value === 'string') {
      variables[key] = value;
    }
  }
  return variables;
};

// ─────────────────────────────────────────────────────────────────────────────
// Sanitization
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Sanitize Common Name for use in filenames and DNS names.
 * Removes accents, converts to lowercase, replaces invalid chars with hyphens.
 */
export const sanitizeCommonName = (cn: string): string => {
  return cn
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9.-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
};

// ─────────────────────────────────────────────────────────────────────────────
// Subject Resolution
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolve the CSR Subject from various sources (CLI, Preset, Defaults).
 */
export const resolveSubject = (
  options: GenerateOptions,
  preset: ConfigPreset,
  defaults: ConfigPkiDefaults,
  sanitizeName: boolean = true
): CsrSubject => {
  const rawCn = (options.cn as string) || (options.commonName as string);
  const commonName = rawCn && sanitizeName ? sanitizeCommonName(rawCn) : rawCn;

  const subject: CsrSubject = {
    commonName,
    countryName: (options.countryName as string) || preset.countryName || defaults.countryName,
    stateOrProvinceName: (options.stateOrProvinceName as string) || defaults.stateOrProvinceName,
    localityName: (options.localityName as string) || defaults.localityName,
    organizationName:
      (options.organizationName as string) || preset.organizationName || defaults.organizationName,
    organizationalUnitName:
      (options.organizationalUnitName as string | string[]) || preset.organizationalUnitName,
    emailAddress: options.emailAddress as string,
  };

  const variableMap = buildVariableMap(options);

  // Perform variable substitution on organizationalUnitName if it's a string or array
  if (typeof subject.organizationalUnitName === 'string') {
    subject.organizationalUnitName = substituteVariables(
      subject.organizationalUnitName,
      variableMap
    );
  } else if (Array.isArray(subject.organizationalUnitName)) {
    subject.organizationalUnitName = subject.organizationalUnitName.map((ou) =>
      substituteVariables(ou, variableMap)
    );
  }

  if (!subject.commonName) {
    throw new Error(
      'Common Name (CN) is required. Please provide it via --cn or preset variables.'
    );
  }

  return subject;
};

// ─────────────────────────────────────────────────────────────────────────────
// Extensions Resolution
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolve CSR Extensions (SANs) from Preset.
 */
export const resolveExtensions = (
  preset: ConfigPreset,
  subject: CsrSubject,
  options: GenerateOptions,
  sanitizeName: boolean = true
): { subjectAltName?: string[] } => {
  const extensions: { subjectAltName?: string[] } = {};

  if (preset.subjectAltName?.templates) {
    extensions.subjectAltName = preset.subjectAltName.templates.map((tmpl) => {
      let sanitizedCn = subject.commonName;

      if (sanitizeName) {
        sanitizedCn = sanitizeCommonName(subject.commonName);
      } else {
        // Strict validation if sanitization is disabled
        if (!/^[a-zA-Z0-9._-]+$/.test(subject.commonName)) {
          throw new Error(
            `Common Name "${subject.commonName}" contains invalid characters for DNS usage. Enable 'pki.sanitizeName' in config to auto-fix, or correct the input.`
          );
        }
      }

      // Build variable map (COMMON_NAME + options)
      return substituteVariables(tmpl, {
        COMMON_NAME: sanitizedCn,
        ...buildVariableMap(options),
      });
    });
  }

  return extensions;
};

// ─────────────────────────────────────────────────────────────────────────────
// Filename Resolution
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolve the output filename based on storage config and subject.
 */
export const resolveFilename = (
  storage: ConfigStorage,
  subject: CsrSubject,
  presetName: string,
  overrideBaseName?: string
): string => {
  // If basename was extracted from --out file path, use it
  if (overrideBaseName) {
    return overrideBaseName;
  }

  const timestampFormat = storage.filename.timestampFormat || 'yyyyMMdd_HHmmss';
  const filenameFormat = storage.filename.format || '{{COMMON_NAME}}_{{TIMESTAMP}}';

  logger.debug(`Using timestamp format: ${timestampFormat}`);
  logger.debug(`Using filename format: ${filenameFormat}`);

  const timestamp = format(new Date(), timestampFormat);
  const sanitizedCn = sanitizeCommonName(subject.commonName);

  return substituteVariables(filenameFormat, {
    COMMON_NAME: sanitizedCn,
    TIMESTAMP: timestamp,
    PRESET: presetName,
  });
};

// ─────────────────────────────────────────────────────────────────────────────
// Preset Resolution
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolve preset from CLI options or interactive selection.
 */
export const resolvePreset = async (
  options: GenerateOptions,
  config: AppConfig
): Promise<{ presetName: string; preset: ConfigPreset }> => {
  let presetName = options.preset;

  // Case 1: No Preset AND No CN -> Interactive Wizard
  if (!presetName && !options.cn) {
    logger.debug('Entering interactive mode...');
    presetName = await PromptUtils.selectPreset(config.presets || {});
  }

  if (presetName === 'exit') {
    process.exit(0);
  }

  // Case 2: No Preset, but CN provided -> Use Default Preset
  if (!presetName && options.cn) {
    if (config.pki.defaults.preset) {
      presetName = config.pki.defaults.preset;
      logger.debug(`Using default preset from config: ${presetName}`);
    } else {
      throw new Error(
        'No preset specified and no default preset configured. Please use --preset or configure pki.defaults.preset.'
      );
    }
  }

  // Case 3: Manual Wizard Selected
  if (presetName === 'manual_wizard') {
    return {
      presetName: 'manual',
      preset: { description: 'Manual Configuration' },
    };
  }

  const preset = config.presets?.[presetName as string];

  if (!presetName || !preset) {
    logger.debug(`Available presets: ${Object.keys(config.presets || {}).join(', ')}`);
    throw new Error(`Preset '${presetName}' not found in configuration.`);
  }

  return { presetName, preset };
};

// ─────────────────────────────────────────────────────────────────────────────
// Key Pair Resolution
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolve Key Pair: Generate new or load existing.
 */
export const resolveKeyPair = async (
  options: GenerateOptions,
  config: AppConfig,
  pkiService: PkiService,
  spinner: ora.Ora
): Promise<GeneratedKeyPair> => {
  if (options.key) {
    const keyPath = path.resolve(options.key);
    if (!(await fileExistsAsync(keyPath))) {
      throw new Error(`Private key file not found: ${keyPath}`);
    }

    if (spinner.isSpinning) spinner.text = `Loading Private Key from ${keyPath}...`;
    logger.debug(`Loading private key from: ${keyPath}`);

    // Note: Loading existing keys only supports RSA for now
    // ECC key loading would require detecting key type from PEM
    const privateKey = pkiService.loadPrivateKey(keyPath) as forge.pki.rsa.PrivateKey;
    const publicKey = forge.pki.setRsaPublicKey(privateKey.n, privateKey.e);
    const privateKeyPem = forge.pki.privateKeyToPem(privateKey);
    const publicKeyPem = forge.pki.publicKeyToPem(publicKey);

    if (spinner.isSpinning) spinner.succeed('Private Key Loaded Successfully!');
    return {
      type: 'rsa',
      privateKey,
      publicKey,
      privateKeyPem,
      publicKeyPem,
    };
  }

  // Generate Key Pair based on algorithm config
  if (spinner.isSpinning) spinner.text = 'Generating Key Pair...';

  const keysConfig = config.pki.keys;

  // Note: Ternary chain is intentional here instead of handler map.
  // ConfigPkiKeys is a discriminated union; the ternary allows TypeScript
  // to narrow the type and access algo-specific properties (size, curve).
  const generator =
    keysConfig.algo === 'rsa'
      ? {
          log: () => logger.debug(`Generating RSA key pair (${keysConfig.size} bits)...`),
          generate: () => pkiService.generateKeyPair({ algo: 'rsa', size: keysConfig.size }),
        }
      : keysConfig.algo === 'ecdsa'
        ? {
            log: () => logger.debug(`Generating ECDSA key pair (${keysConfig.curve})...`),
            generate: () => pkiService.generateKeyPair({ algo: 'ecdsa', curve: keysConfig.curve }),
          }
        : {
            log: () => logger.debug('Generating Ed25519 key pair...'),
            generate: () => pkiService.generateKeyPair({ algo: 'ed25519' }),
          };

  generator.log();
  const keyPair = await generator.generate();
  if (spinner.isSpinning) spinner.succeed('Key Pair Generated Successfully!');
  return keyPair;
};

// ─────────────────────────────────────────────────────────────────────────────
// Output Paths Resolution
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolve output paths based on --out option.
 * Detection logic:
 * - Ends with / or \ → directory
 * - Is an existing directory → directory
 * - Has cert extension (.csr, .key, .pem) → file path (extract basename)
 * - Otherwise → directory (will be created)
 */
export const resolveOutputPaths = async (
  options: GenerateOptions,
  config: AppConfig,
  subject: CsrSubject,
  presetName: string
): Promise<{ outDir: string; keyPath: string; csrPath: string }> => {
  const allowedDirs = ensureAllowedOutputDirs(config.storage.paths.allowedOutputDirs);
  const defaultDir = config.storage.paths.output || process.cwd();
  let outDir: string;
  let baseName: string;

  if (options.out) {
    const outPath = options.out;
    const pathModule = getPathModule(outPath);
    const endsWithSlash = outPath.endsWith('/') || outPath.endsWith('\\');
    let isExistingDir = false;
    try {
      const stat = await fs.stat(outPath);
      isExistingDir = stat.isDirectory();
    } catch {
      isExistingDir = false;
    }
    const ext = pathModule.extname(outPath).toLowerCase();
    const isCertExtension = ALL_PKI_EXTENSIONS.includes(ext);

    if (endsWithSlash || isExistingDir) {
      // It's a directory
      outDir = outPath.replace(/[/\\]+$/, ''); // Remove trailing slashes
      baseName = resolveFilename(config.storage, subject, presetName);
    } else if (isCertExtension) {
      // It's a file path - extract directory and use basename (without ext)
      outDir = pathModule.dirname(outPath);
      baseName = pathModule.basename(outPath, ext);
    } else {
      // Treat as directory (will be created)
      outDir = outPath;
      baseName = resolveFilename(config.storage, subject, presetName);
    }
  } else {
    outDir = defaultDir;
    baseName = resolveFilename(config.storage, subject, presetName);
  }

  // Resolve to absolute and validate before writing
  const pathModule = getPathModule(outDir);
  outDir = pathModule.resolve(outDir);
  const keyPath = options.keyFile
    ? pathModule.resolve(outDir, options.keyFile)
    : pathModule.join(outDir, `${baseName}.key`);
  const csrPath = options.csrFile
    ? pathModule.resolve(outDir, options.csrFile)
    : pathModule.join(outDir, `${baseName}.csr`);

  await assertAllowedOutputPath(keyPath, allowedDirs);
  await assertAllowedOutputPath(csrPath, allowedDirs);

  if (!(await fileExistsAsync(outDir))) {
    await ensureDirAsync(outDir);
    logger.debug(`Created output directory: ${outDir}`);
  }

  return { outDir, keyPath, csrPath };
};
