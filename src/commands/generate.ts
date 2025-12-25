/**
 * Generate command - Create key pairs and CSRs.
 *
 * @remarks
 * This command uses dependency injection. Services are received from the
 * composition root via `runGenerate()` or lazy-loaded for backward compatibility.
 *
 * @module commands/generate
 */

import { Command } from 'commander';
import ora from 'ora';
import { AppConfig, ConfigPreset } from '../config/schema';
import type { ConfigService } from '../config/service';
import type { PkiService } from '../services/pki.service';
import { handleEscInterrupt } from '../utils/interrupted-prompt';
import { logger } from '../utils/logger';
import { PromptUtils } from '../utils/prompts';

// Import from generate/ modules
import {
  GenerateOptions,
  handleManualWizard,
  handleStandardPreset,
  parseCliVariables,
  processManifest,
  resolveExtensions,
  resolveKeyPair,
  resolveOutputPaths,
  resolvePreset,
  resolveSubject,
  saveGeneratedFiles,
} from './generate/index';

/**
 * Dependencies required by the generate command.
 */
export interface GenerateCommandDeps {
  configService: ConfigService;
  pkiService: PkiService;
}

// ─────────────────────────────────────────────────────────────────────────────
// Core Generation Logic
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Execute generation and save files.
 *
 * @param options - Generation options from CLI
 * @param config - Application configuration
 * @param presetName - Name of the preset being used
 * @param preset - Preset configuration
 * @param pkiService - PKI service instance (injected dependency)
 */
const generateAndSave = async (
  options: GenerateOptions,
  config: AppConfig,
  presetName: string,
  preset: ConfigPreset,
  pkiService: PkiService
): Promise<void> => {
  const isSilent = logger.isSilent();
  const spinner = ora({
    text: 'Initializing...',
    color: 'green',
    isEnabled: !isSilent,
  });

  if (!isSilent) spinner.start();

  // Give the spinner a moment to render
  await new Promise((resolve) => setTimeout(resolve, 0));

  try {
    // Merge preset keys into config if preset defines key algorithm
    if (preset.keys) {
      logger.debug(`Preset overrides key algorithm: ${preset.keys.algo}`);
      type PresetKeys = NonNullable<ConfigPreset['keys']>;
      type PresetKeyAlgo = PresetKeys['algo'];

      const encoding = config.pki.keys.encoding;
      const builders = {
        rsa: (k: PresetKeys): AppConfig['pki']['keys'] => ({
          algo: 'rsa',
          size: k.size ?? 2048,
          encoding,
        }),
        ecdsa: (k: PresetKeys): AppConfig['pki']['keys'] | undefined => {
          const curve = k.curve;
          if (!curve) return undefined;
          return { algo: 'ecdsa', curve, encoding };
        },
        ed25519: (_k: PresetKeys): AppConfig['pki']['keys'] => ({ algo: 'ed25519', encoding }),
      } satisfies Record<PresetKeyAlgo, (k: PresetKeys) => AppConfig['pki']['keys'] | undefined>;

      const nextKeys = builders[preset.keys.algo](preset.keys);
      if (nextKeys) {
        config.pki.keys = nextKeys;
      }
    }

    const keyPair = await resolveKeyPair(options, config, pkiService, spinner);
    logger.debug(`Private Key Length: ${keyPair.privateKeyPem.length}`);

    // Generate CSR
    if (!isSilent) spinner.start('Generating CSR...');

    // Preset overrides global config for sanitization
    // Priority: Preset > Global Config > Default (true)
    let sanitizeName = true;
    if (preset.sanitizeName !== undefined) {
      sanitizeName = preset.sanitizeName;
    } else if (config.pki.sanitizeName !== undefined) {
      sanitizeName = config.pki.sanitizeName;
    }

    logger.debug(`Sanitize Name: ${sanitizeName}`);

    const subject = resolveSubject(options, preset, config.pki.defaults, sanitizeName);
    const extensions = resolveExtensions(preset, subject, options, sanitizeName);
    logger.debug('Resolved CSR Subject:', subject);
    if (extensions.subjectAltName) {
      logger.debug('Resolved SANs:', extensions.subjectAltName);
    }

    const csrContent = await pkiService.createCsr({
      keyPair,
      subject,
      extensions,
      signatureAlgo: config.pki.csr.signature,
      encoding: config.pki.csr.encoding,
    });
    if (!isSilent) spinner.succeed('CSR Generated Successfully!');

    // Save Files
    const paths = await resolveOutputPaths(options, config, subject, presetName);
    await saveGeneratedFiles(
      pkiService,
      keyPair,
      csrContent,
      paths,
      config,
      options,
      isSilent,
      spinner
    );
  } catch (err: unknown) {
    if (!isSilent) spinner.fail('Operation Failed');
    throw err;
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Single Certificate Processing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Process a single certificate generation request.
 *
 * @param cn - Common Name from CLI argument
 * @param options - Generation options
 * @param config - Application configuration
 * @param pkiService - PKI service instance (injected dependency)
 */
const processSingle = async (
  cn: string | undefined,
  options: GenerateOptions,
  config: AppConfig,
  pkiService: PkiService
): Promise<void> => {
  if (cn) {
    options.cn = cn;
  }
  logger.debug('Generate command invoked with options:', options);
  logger.debug('Loaded configuration presets:', Object.keys(config.presets || {}));

  let finalOptions = { ...options };

  // Parse --vars into finalOptions
  const parsedVars = parseCliVariables(options.vars);
  finalOptions = { ...finalOptions, ...parsedVars };
  if (parsedVars['COMMON_NAME']) {
    finalOptions.cn = parsedVars['COMMON_NAME'];
  }

  // 1. Determine Preset
  const { presetName, preset } = await resolvePreset(finalOptions, config);
  finalOptions.preset = presetName;

  logger.debug(`Using preset: ${presetName}`, preset);

  // 2. Ensure Common Name is present (Interactive Prompt if missing)
  if (!finalOptions.cn && config.pki.interactive !== false) {
    finalOptions.cn = await PromptUtils.promptForCommonName();
  }

  // 3. Handle Manual Wizard or Standard Variables
  if (presetName === 'manual') {
    await handleManualWizard(config, preset, finalOptions);
  } else {
    finalOptions = await handleStandardPreset(config, preset, finalOptions);
  }

  // 4. Execution
  await generateAndSave(finalOptions, config, presetName, preset, pkiService);
};

// ─────────────────────────────────────────────────────────────────────────────
// Command Entry Point
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Main entry point for the generate command.
 *
 * @param cn - Common Name from CLI argument
 * @param options - Generation options from CLI
 * @param deps - Injected dependencies (optional for backward compatibility)
 *
 * @remarks
 * When called from the composition root, dependencies are injected.
 * When called directly (e.g., from tests), dependencies are lazy-loaded.
 */
export const runGenerate = async (
  cn: string | undefined,
  options: GenerateOptions,
  deps?: GenerateCommandDeps
): Promise<void> => {
  try {
    // Use injected dependencies or lazy-load from container
    let configService: ConfigService;
    let pkiService: PkiService;

    if (deps) {
      configService = deps.configService;
      pkiService = deps.pkiService;
    } else {
      // Lazy load for backward compatibility
      const { getContainer } = await import('../services/container');
      const container = getContainer();
      configService = container.configService;
      pkiService = container.pkiService;
    }

    const config = configService.getConfig();

    // Handle Manifest Mode
    if (options.manifest) {
      if (cn) {
        logger.warn('Common Name argument ignored because --manifest is provided.');
      }
      // Pass pkiService to processManifest callback
      await processManifest(options.manifest, options, config, (opts, cfg, presetName, preset) =>
        generateAndSave(opts, cfg, presetName, preset, pkiService)
      );
      return;
    }

    // Handle Single Mode
    await processSingle(cn, options, config, pkiService);
  } catch (error: unknown) {
    if (handleEscInterrupt(error, 'Generation cancelled.')) return;
    logger.error('Generation failed', error);
    process.exit(1);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Command Definition
// ─────────────────────────────────────────────────────────────────────────────

export const generateCommand = new Command('generate')
  .alias('gen')
  .description('Generate a new key pair and certificate signing request (CSR)')
  .argument('[cn]', 'Common Name (CN)')
  .option('--preset <name>', 'Configuration preset to use')
  .option('--cn <name>', 'Common Name (CN) (optional if positional argument is given)')
  .option('--out <path>', 'Output directory or file path')
  .option('--key <path>', 'Path to existing private key')
  .option('--vars <items...>', 'List of variables (KEY=VALUE)')
  .option('--manifest <path>', 'Path to a YAML manifest file for batch generation')
  .option('--force', 'Overwrite existing files')
  .action(async (cn: string | undefined, options: GenerateOptions) => {
    await runGenerate(cn, options);
  });
