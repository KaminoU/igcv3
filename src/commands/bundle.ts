import { Command } from 'commander';
import inquirer from 'inquirer';
import yaml from 'js-yaml';
import forge from 'node-forge';
import path from 'path';
import { z } from 'zod';
import { RESOURCE_LIMITS } from '../config/constants';
import type { AppConfig } from '../config/schema';
import type { ConfigService } from '../config/service';
import {
  collectCertFilesWithLogger,
  createCertCache,
  validateAndSortChain,
} from '../lib/bundle-helpers';
// Type-only import (no runtime cost)
import type { BundleHelpersLogger, UniversalCertData } from '../lib/bundle-helpers';
import type { CertificateInfo } from '../lib/cert-parser';
import { getCN } from '../lib/chain-validator';
import { getErrorMessage } from '../utils/errors';
import {
  fileExists,
  formatFileSize,
  getFileSize,
  readTextFile,
  writeTextFile,
} from '../utils/file';
import { logger } from '../utils/logger';
import {
  assertAllowedOutputPath,
  ensureAllowedOutputDirs,
  resolveOutputPath,
} from '../utils/output-path';
import { handleEscInterrupt } from '../utils/interrupted-prompt';
import { PromptUtils } from '../utils/prompts';

const BUNDLE_HELPERS_LOGGER: BundleHelpersLogger = {
  debug: logger.debug.bind(logger),
  warn: logger.warn.bind(logger),
};

export interface BundleCommandDeps {
  configService: ConfigService;
}

const logChainValidation = (
  chain: forge.pki.Certificate[],
  isValid: boolean,
  errors: string[]
): void => {
  if (isValid) {
    logger.success('Chain validation: OK');
    for (let i = 0; i < chain.length; i++) {
      const cert = chain[i];
      // Guard clause: skip if cert is undefined
      if (!cert) continue;
      const cn = getCN(cert);
      const prefix = i === 0 ? '📄 Leaf' : i === chain.length - 1 ? '🔐 Root' : `📋 Int${i}`;
      logger.output(logger.muted(`   ${prefix}: ${cn}`));
    }
    return;
  }

  logger.warn('Chain validation: FAILED');
  for (const error of errors) {
    logger.output(logger.style(`   • ${error}`, { color: 'red' }));
  }
};

const logOrphans = (orphans: forge.pki.Certificate[]): void => {
  logger.warn(`Found ${orphans.length} orphan certificate(s) not in chain:`);
  for (const orphan of orphans) {
    logger.output(logger.style(`   • ${getCN(orphan)}`, { color: 'yellow' }));
  }
};

const logReorder = (reorderLog: string[]): void => {
  logger.info('🔄 Chain auto-sorted by AKI/SKI matching');
  for (const logLine of reorderLog) {
    logger.output(logger.muted(`   ${logLine}`));
  }
};

export const bundleCommand = new Command('bundle')
  .description('Create a certificate bundle (fullchain) from a leaf certificate')
  .argument('[leaf]', 'Path to the leaf certificate')
  .option('--chain <path>', 'Path to a YAML configuration file defining the chain')
  .option('--intermediate <paths...>', 'Path(s) to intermediate certificate(s)')
  .option('--root <path>', 'Path to the root certificate')
  .option('--auto <paths...>', 'Auto-detect chain from files/directory (leaf, intermediates, root)')
  .option('--out <file>', 'Output file path for the bundle')
  .action(async (leafArg, options) => {
    await runBundle(leafArg, options);
  });

// ─────────────────────────────────────────────────────────────────────────────
// Zod Schemas for Type-Safe YAML Parsing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Schema for string or array of strings (used for intermediates).
 */
const StringOrArraySchema = z.union([z.string(), z.array(z.string())]);

/**
 * Schema for nested chain configuration block.
 */
const ChainConfigSchema = z.object({
  intermediates: StringOrArraySchema.optional(),
  root: z.string().optional(),
});

/**
 * Schema for bundle configuration file.
 * Supports both nested format (chain.intermediates) and legacy flat format (intermediate).
 */
const BundleConfigSchema = z.object({
  chain: ChainConfigSchema.optional(),
  // Legacy flat format support
  intermediate: StringOrArraySchema.optional(),
  root: z.string().optional(),
});

/** Type inferred from Zod schema */
type BundleConfig = z.infer<typeof BundleConfigSchema>;

/** Type for ChainConfig (used by BundleConfig.chain) */
type _ChainConfig = z.infer<typeof ChainConfigSchema>;

/**
 * Parse and validate bundle configuration from YAML.
 * Uses Zod for type-safe parsing with descriptive error messages.
 *
 * @param parsed - Raw parsed YAML content
 * @param configPath - Path to config file (for error messages)
 * @returns Validated BundleConfig
 * @throws {Error} If validation fails with descriptive message
 */
const parseBundleConfig = (parsed: unknown, configPath: string): BundleConfig => {
  const result = BundleConfigSchema.safeParse(parsed);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid bundle config in ${configPath}: ${issues}`);
  }

  return result.data;
};

/**
 * Options for the bundle command (CLI flags)
 * @internal
 */
interface BundleOptions {
  /** Path to chain config YAML file */
  chain?: string;
  /** Paths to intermediate certificate files */
  intermediate?: string[];
  /** Path to root certificate file */
  root?: string;
  /** Auto-detect chain from files/directory */
  auto?: string[];
  /** Output file path for the bundle */
  out?: string;
}

const getLeafPath = async (leafArg?: string): Promise<string> => {
  if (leafArg) return leafArg;
  return PromptUtils.promptCertFile('Select the Leaf Certificate:');
};

const getChainFromConfig = (
  configPath: string
): { intermediates: string[]; root?: string; basePath: string } => {
  logger.debug(`Loading chain configuration from ${configPath}`);
  if (!fileExists(configPath)) {
    throw new Error(`Config file not found: ${configPath}`);
  }
  const configContent = readTextFile(configPath);
  const parsed = yaml.load(configContent);
  // Type-safe parsing with Zod schema
  const config = parseBundleConfig(parsed, configPath);
  const basePath = path.dirname(configPath);

  // Support both nested (chain.intermediates) and flat (intermediate) formats
  let rawIntermediates: string | string[] | undefined;
  let rawRoot: string | undefined;

  if (config.chain) {
    // New nested format: chain.intermediates, chain.root
    rawIntermediates = config.chain.intermediates;
    rawRoot = config.chain.root;
  } else {
    // Legacy flat format: intermediate, root
    rawIntermediates = config.intermediate;
    rawRoot = config.root;
  }

  const intermediates = rawIntermediates
    ? Array.isArray(rawIntermediates)
      ? rawIntermediates
      : [rawIntermediates]
    : [];

  return { intermediates, root: rawRoot, basePath };
};

const getChainInteractive = async (
  initialIntermediates: string[]
): Promise<{ intermediates: string[]; root?: string }> => {
  logger.debug('Entering interactive mode to build the chain...');
  const intermediates = [...initialIntermediates];
  let root: string | undefined;

  // Add Intermediates
  let addMore = true;
  while (addMore) {
    const { addIntermediate } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'addIntermediate',
        message: 'Do you want to add an Intermediate Certificate?',
        default: intermediates.length === 0, // Default yes for the first one
      },
    ]);

    if (addIntermediate) {
      const file = await PromptUtils.promptCertFile('Select Intermediate Certificate:');
      intermediates.push(file);
    } else {
      addMore = false;
    }
  }

  // Add Root
  const { addRoot } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'addRoot',
      message: 'Do you want to add a Root Certificate?',
      default: false,
    },
  ]);

  if (addRoot) {
    const file = await PromptUtils.promptCertFile('Select Root Certificate:');
    root = file;
  }

  return { intermediates, root };
};

const buildBundleContent = (leafPath: string, intermediates: string[], root?: string): string => {
  logger.info('Building bundle...');

  // OOM Safety: Check total bundle size before reading files into memory
  const { MAX_BUNDLE_SIZE } = RESOURCE_LIMITS;
  const allFiles = [leafPath, ...intermediates];
  if (root) {
    allFiles.push(root);
  }

  let totalSize = 0;
  for (const file of allFiles) {
    if (!fileExists(file)) {
      throw new Error(`Certificate file not found: ${file}`);
    }
    const size = getFileSize(file);
    if (size < 0) {
      throw new Error(`Cannot read file size: ${file}`);
    }
    totalSize += size;
  }

  if (totalSize > MAX_BUNDLE_SIZE) {
    throw new Error(
      `Bundle size limit exceeded: ${formatFileSize(totalSize)} > ${formatFileSize(MAX_BUNDLE_SIZE)}. ` +
        `This prevents out-of-memory errors. Please reduce the number or size of certificates.`
    );
  }

  logger.debug(
    `Bundle total size: ${formatFileSize(totalSize)} (within ${formatFileSize(MAX_BUNDLE_SIZE)} limit)`
  );

  // Now safe to read all files into memory
  // Use array.join() pattern to avoid O(n²) string concatenation
  const parts: string[] = [readTextFile(leafPath).trim()];

  for (const inter of intermediates) {
    logger.info(`Adding Intermediate: ${logger.style(inter, { color: 'cyan' })}`);
    parts.push(readTextFile(inter).trim());
  }

  if (root) {
    logger.info(`Adding Root: ${logger.style(root, { color: 'cyan' })}`);
    parts.push(readTextFile(root).trim());
  }

  return parts.join('\n');
};

const saveBundle = async (
  content: string,
  leafPath: string,
  options: BundleOptions,
  isInteractive: boolean,
  config: AppConfig
) => {
  const allowedDirs = ensureAllowedOutputDirs(config.storage.paths.allowedOutputDirs);
  // Generate default filename based on leaf certificate name
  const parse = path.parse(leafPath);
  const defaultFilename = `${parse.name}.bundle.pem`;

  let finalPath: string;

  if (options.out) {
    // Use resolveOutputPath for intelligent path handling
    const resolved = await resolveOutputPath({
      out: options.out,
      defaultFilename,
      extension: '.pem',
      createDir: true,
      allowedDirs,
    });
    finalPath = resolved.filePath;

    if (resolved.dirCreated) {
      logger.debug(`Created directory: ${resolved.directory}`);
    }
  } else if (isInteractive) {
    // Interactive mode: prompt for output path
    const defaultPath = path.join(parse.dir || '.', defaultFilename);
    const { out } = await inquirer.prompt([
      {
        type: 'input',
        name: 'out',
        message: 'Output file path:',
        default: defaultPath,
      },
    ]);

    const resolved = await resolveOutputPath({
      out,
      defaultFilename,
      extension: '.pem',
      createDir: true,
      allowedDirs,
    });
    finalPath = resolved.filePath;
  } else {
    // No --out and not interactive: use leaf directory
    finalPath = path.join(parse.dir || '.', defaultFilename);
    await assertAllowedOutputPath(finalPath, allowedDirs);
  }

  writeTextFile(finalPath, content);
  logger.success(`Bundle created successfully at: ${logger.bold(finalPath)}`);

  const certCount = (content.match(/BEGIN CERTIFICATE/g) || []).length;
  logger.raw(logger.muted(`Bundle contains ${certCount} certificates.`));
};

/**
 * Result of chain validation and sorting.
 */
interface ChainValidationResult {
  /** Whether to continue with bundle creation */
  shouldContinue: boolean;
  /** Sorted intermediate paths (may differ from input order) */
  sortedIntermediates: string[];
  /** Root path (unchanged) */
  sortedRoot: string | undefined;
}

/**
 * Handle orphan certificates (UI interaction).
 */
const handleOrphans = async (
  orphans: forge.pki.Certificate[],
  isInteractive: boolean
): Promise<boolean> => {
  logOrphans(orphans);

  if (isInteractive) {
    const { ignoreOrphans } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'ignoreOrphans',
        message: 'Some certificates could not be chained. Ignore and continue?',
        default: false,
      },
    ]);
    return ignoreOrphans;
  }

  // Non-interactive: fail on orphans
  throw new Error(`${orphans.length} certificate(s) could not be chained. Check AKI/SKI match.`);
};

/**
 * Handle invalid chain (UI interaction).
 */
const handleInvalidChain = async (
  errors: string[],
  isInteractive: boolean,
  sortedIntermediates: string[],
  originalIntermediates: string[],
  sortedRoot: string | undefined
): Promise<ChainValidationResult> => {
  logger.warn('Chain validation: FAILED');
  for (const error of errors) {
    logger.raw(logger.style(`   • ${error}`, { color: 'red' }));
  }

  if (isInteractive) {
    const { continueAnyway } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'continueAnyway',
        message: 'The chain appears invalid. Continue anyway?',
        default: false,
      },
    ]);
    return {
      shouldContinue: continueAnyway,
      sortedIntermediates:
        sortedIntermediates.length > 0 ? sortedIntermediates : originalIntermediates,
      sortedRoot,
    };
  }

  // Non-interactive: fail
  throw new Error('Chain validation failed. Use interactive mode to override.');
};

/**
 * Validate and auto-sort the certificate chain using AKI/SKI.
 * Returns sorted paths and whether to continue.
 */
const validateBundleChain = async (
  leafPath: string,
  intermediates: string[],
  root: string | undefined,
  isInteractive: boolean
): Promise<ChainValidationResult> => {
  logger.info('Validating certificate chain (AKI/SKI)...');

  // Performance: Create cache to avoid redundant parses
  const cache = createCertCache();
  logger.debug('Certificate parse caching enabled');

  // Use helper for pure validation/sorting logic (with caching)
  const result = validateAndSortChain(leafPath, intermediates, root, BUNDLE_HELPERS_LOGGER, cache);

  // Handle ECDSA leaf (can't validate)
  if (result.chain.length === 0 && result.errors.length > 0) {
    const firstError = result.errors[0];
    if (firstError) {
      logger.warn(firstError);
    }
    return { shouldContinue: true, sortedIntermediates: intermediates, sortedRoot: root };
  }

  // Log reordering if happened
  if (result.wasReordered) {
    logReorder(result.reorderLog);
  }

  // Handle orphan certificates
  if (result.orphans.length > 0) {
    const shouldContinue = await handleOrphans(result.orphans, isInteractive);
    if (!shouldContinue) {
      return { shouldContinue: false, sortedIntermediates: [], sortedRoot: undefined };
    }
  }

  // Handle validation result
  if (result.isValid) {
    logChainValidation(result.chain, true, []);
    return {
      shouldContinue: true,
      sortedIntermediates: result.sortedIntermediates,
      sortedRoot: result.sortedRoot,
    };
  }

  // Chain has errors - delegate to UI handler
  return handleInvalidChain(
    result.errors,
    isInteractive,
    result.sortedIntermediates,
    intermediates,
    result.sortedRoot
  );
};

/**
 * Parse certificate files and return parsed data (RSA + ECDSA/Ed25519).
 * Uses lazy-loaded universal parser for better startup performance.
 */
const parseAllCertFilesUniversal = async (certFiles: string[]): Promise<UniversalCertData[]> => {
  // Lazy load heavy dependencies
  const { parseCertFileUniversal } = await import('../lib/bundle-helpers');

  const certData: UniversalCertData[] = [];

  for (const certPath of certFiles) {
    const parseResult = parseCertFileUniversal(certPath);
    if (parseResult.errors.length > 0 && parseResult.certs.length === 0) {
      logger.warn(`Could not parse: ${certPath} - ${parseResult.errors.join(', ')}`);
    } else {
      certData.push(...parseResult.certs);
      if (parseResult.errors.length > 0) {
        // Partial success - some certs couldn't be parsed
        logger.debug(`Partial parse: ${certPath} - ${parseResult.errors.join(', ')}`);
      }
    }
  }

  return certData;
};

/**
 * Handle multiple leaf certificate error.
 */
const handleMultipleLeafsUniversal = (leafCandidates: CertificateInfo[]): never => {
  logger.error('Multiple leaf certificates detected:');
  for (const leafCert of leafCandidates) {
    logger.raw(logger.style(`   • ${leafCert.cn}`, { color: 'red' }));
  }
  logger.raw(logger.muted('\nCannot auto-build bundle from multiple chains.'));
  logger.raw(
    logger.muted('Please specify files explicitly or use a directory with a single chain.')
  );
  throw new Error('Multiple leaf certificates detected. Cannot determine which chain to build.');
};

/**
 * Build PEM content from certificate chain.
 */
const buildPemFromChainUniversal = (chain: CertificateInfo[]): string => {
  return chain.map((cert) => cert.pem.trim()).join('\n');
};

/**
 * Run bundle in full auto mode: detect leaf, intermediates, and root automatically.
 * Supports RSA, ECDSA, and Ed25519 certificates.
 * Uses lazy-loaded universal parser for better startup performance.
 */
const runAutoBundle = async (
  autoPaths: string[],
  options: BundleOptions,
  config: AppConfig
): Promise<void> => {
  logger.info('🔍 Auto-detect mode: analyzing certificates...');

  // Collect and parse certificates (universal parser)
  const certFiles = await collectCertFilesWithLogger(autoPaths, BUNDLE_HELPERS_LOGGER);
  if (certFiles.length === 0) {
    throw new Error(
      'No certificate files found. Expected .pem, .crt, .cer, or .der files in the provided paths.'
    );
  }
  logger.info(`Found ${certFiles.length} certificate file(s)`);

  const certData = await parseAllCertFilesUniversal(certFiles);
  if (certData.length === 0) {
    throw new Error(
      'Could not parse any certificates. Ensure files contain valid X.509 certificates in PEM or DER format.'
    );
  }
  logger.info(`Parsed ${certData.length} certificate(s)`);

  // Lazy load cert-parser for chain building/validation
  const { buildAutoChainUniversal, validateChainUniversal } = await import('../lib/cert-parser');

  // Build and validate chain (universal algorithm)
  const autoResult = buildAutoChainUniversal(certData.map((d) => d.cert));

  // Show detection log
  for (const logLine of autoResult.log) {
    logger.raw(logger.muted(`   ${logLine}`));
  }

  // Handle errors
  if (autoResult.multipleLeafs) {
    handleMultipleLeafsUniversal(autoResult.leafCandidates);
  }

  if (!autoResult.chain) {
    throw new Error('Could not build chain: no leaf certificate detected.');
  }

  // Validate chain
  const validation = validateChainUniversal(autoResult.chain);
  if (!validation.allValid) {
    logger.warn('Chain validation: FAILED');
    for (const error of validation.errors) {
      logger.raw(logger.style(`   • ${error}`, { color: 'red' }));
    }
    throw new Error('Auto-detected chain failed validation.');
  }

  logger.success('Chain validation: OK ✅');
  logger.raw(logger.muted('   Final chain order:'));
  for (let i = 0; i < autoResult.chain.length; i++) {
    const cert = autoResult.chain[i];
    // Guard clause: skip if cert is undefined
    if (!cert) continue;
    const prefix =
      i === 0 ? '📄 Leaf' : i === autoResult.chain.length - 1 ? '🔐 Root' : `📋 Int${i}`;
    logger.raw(logger.muted(`     ${prefix}: ${cert.cn}`));
  }

  // Build and save bundle
  logger.info('Building bundle...');
  const bundleContent = buildPemFromChainUniversal(autoResult.chain);

  // Get leaf CN with guard clause
  const leafCert = autoResult.chain[0];
  const leafCN = leafCert?.cn ?? 'unknown';
  const defaultFilename = `${leafCN.replace(/[^a-zA-Z0-9.-]/g, '_')}.bundle.pem`;

  const allowedDirs = ensureAllowedOutputDirs(config.storage.paths.allowedOutputDirs);
  const outputResult = await resolveOutputPath({
    out: options.out,
    defaultDir: '.',
    defaultFilename,
    extension: '.pem',
    createDir: true,
    allowedDirs,
  });

  writeTextFile(outputResult.filePath, bundleContent);
  logger.success(
    `Bundle created successfully at: ${logger.style(outputResult.filePath, { color: 'cyan' })}`
  );

  const certCount = autoResult.chain.length;
  logger.raw(logger.muted(`Bundle contains ${certCount} certificates.`));
};

type BundleInputs =
  | { handledAuto: true }
  | {
      leafPath: string;
      intermediates: string[];
      root: string | undefined;
      isInteractive: boolean;
    };

const resolveBundleInputs = async (
  leafArg: string | undefined,
  options: BundleOptions,
  config: AppConfig
): Promise<BundleInputs> => {
  const hasAutoMode = options.auto && options.auto.length > 0;
  const hasChainConfig = !!options.chain;
  const hasCliFlags = (options.intermediate && options.intermediate.length > 0) || !!options.root;

  const modeCount = [hasAutoMode, hasChainConfig, hasCliFlags].filter(Boolean).length;
  if (modeCount > 1) {
    logger.error('Cannot combine --auto, --chain, and --intermediate/--root.');
    logger.raw(logger.muted('Use one of:'));
    logger.raw(logger.muted('   --auto <files...>     (full auto-detection)'));
    logger.raw(logger.muted('   --chain <config.yml>  (chain defined in YAML)'));
    logger.raw(logger.muted('   --intermediate/--root (chain defined via CLI)'));
    return { handledAuto: true };
  }

  if (hasAutoMode && options.auto) {
    await runAutoBundle(options.auto, options, config);
    return { handledAuto: true };
  }

  const leafPath = await getLeafPath(leafArg);
  if (!fileExists(leafPath)) {
    throw new Error(`Leaf certificate not found: ${leafPath}`);
  }

  if (hasCliFlags) {
    logger.debug('Using CLI flags for chain construction');
    return {
      leafPath,
      intermediates: options.intermediate || [],
      root: options.root,
      isInteractive: false,
    };
  }

  if (options.chain) {
    const configChain = getChainFromConfig(options.chain);
    const intermediates = configChain.intermediates.map((p) =>
      path.isAbsolute(p) ? p : path.join(configChain.basePath, p)
    );
    const root = configChain.root
      ? path.isAbsolute(configChain.root)
        ? configChain.root
        : path.join(configChain.basePath, configChain.root)
      : undefined;
    return { leafPath, intermediates, root, isInteractive: false };
  }

  const interactiveChain = await getChainInteractive([]);
  return {
    leafPath,
    intermediates: interactiveChain.intermediates,
    root: interactiveChain.root,
    isInteractive: true,
  };
};

export const runBundle = async (
  leafArg: string | undefined,
  options: BundleOptions,
  deps?: BundleCommandDeps
) => {
  try {
    let configService: ConfigService;
    if (deps?.configService) {
      configService = deps.configService;
    } else {
      const { getContainer } = await import('../services/container');
      configService = getContainer().configService;
    }
    const config = configService.getConfig();

    const inputs = await resolveBundleInputs(leafArg, options, config);
    if ('handledAuto' in inputs) {
      return;
    }

    const validationResult = await validateBundleChain(
      inputs.leafPath,
      inputs.intermediates,
      inputs.root,
      inputs.isInteractive
    );
    if (!validationResult.shouldContinue) {
      logger.info('Bundle creation cancelled.');
      return;
    }

    const bundleContent = buildBundleContent(
      inputs.leafPath,
      validationResult.sortedIntermediates,
      validationResult.sortedRoot
    );
    await saveBundle(bundleContent, inputs.leafPath, options, inputs.isInteractive, config);
  } catch (error: unknown) {
    if (handleEscInterrupt(error, 'Bundle creation cancelled.')) return;
    logger.error(`Error creating bundle: ${getErrorMessage(error)}`);
    process.exit(1);
  }
};
