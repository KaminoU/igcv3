import { Command } from 'commander';
import fs from 'fs';
import inquirer from 'inquirer';
import path from 'path';
import { handleEscInterrupt } from '../utils/interrupted-prompt';
import {
  CHAIN_CONFIG_FILENAME,
  CONFIG_FILENAME,
  INTERNAL_CHAIN_CONFIG_PATH,
  INTERNAL_CONFIG_PATH,
  INTERNAL_MANIFEST_PATH,
} from '../config/constants';
import type { ConfigService } from '../config/service';
import { ensureDir, fileExists } from '../utils/file';
import { logger } from '../utils/logger';
import { assertAllowedOutputPath, ensureAllowedOutputDirs } from '../utils/output-path';
import { getPathModule } from '../utils/path-utils';

type TemplateType = 'all' | 'config' | 'chain' | 'manifest';

/**
 * Options for the scaffold command (CLI flags)
 * @internal
 */
interface ScaffoldOptions {
  /** Overwrite existing files */
  force?: boolean;
  /** Template type to generate */
  template?: TemplateType;
  /** Output directory or file path */
  out?: string;
}

interface OutputConfig {
  outDir: string;
  customFilename?: string;
}

export interface ScaffoldCommandDeps {
  configService: ConfigService;
}

const handleInteractiveMode = async (options: ScaffoldOptions): Promise<boolean> => {
  let template: string;
  try {
    const answer = await inquirer.prompt([
      {
        type: 'list',
        name: 'template',
        message: 'What do you want to scaffold?',
        choices: [
          { name: '🚀 All Templates (Config, Chain, Manifest)', value: 'all' },
          { name: '⚙️ Main Configuration (igcv3.conf.yml)', value: 'config' },
          { name: '🔗 Chain Configuration (chain.conf.yml)', value: 'chain' },
          { name: '📄 Manifest Template (manifest.yml)', value: 'manifest' },
          new inquirer.Separator(),
          { name: '🚪 Exit', value: 'exit' },
        ],
      },
    ]);
    template = answer.template;
  } catch (error) {
    // Menu avec Exit explicite → silencieux
    if (handleEscInterrupt(error)) return false;
    throw error;
  }

  if (template === 'exit') return false;

  options.template = template as TemplateType;
  return true;
};

/**
 * Resolve output configuration from options.
 */
const resolveOutputConfig = (
  options: ScaffoldOptions,
  isAllTemplates: boolean
): OutputConfig | null => {
  const pathModule = getPathModule(options.out ?? process.cwd());
  const outLooksLikeFile = options.out ? pathModule.extname(options.out) === '.yml' : false;

  // Validate: --template all + file path is invalid
  if (isAllTemplates && outLooksLikeFile) {
    logger.error('--out cannot be a file path with --template all (multiple files are generated)');
    logger.info('Use a directory path instead, e.g.: --out ./configs/');
    return null;
  }

  let outDir: string;
  let customFilename: string | undefined;

  if (options.out) {
    if (outLooksLikeFile) {
      outDir = pathModule.dirname(options.out);
      customFilename = pathModule.basename(options.out);
    } else {
      outDir = options.out.replace(/[/\\]$/, '');
    }
  } else {
    outDir = process.cwd();
  }

  return { outDir: pathModule.resolve(outDir), customFilename };
};

/**
 * Copy a template file to the target location.
 */
const scaffoldFile = (
  source: string,
  defaultName: string,
  outDir: string,
  customFilename: string | undefined,
  force: boolean
): void => {
  const name = customFilename || defaultName;
  const targetPath = getPathModule(outDir).join(outDir, name);
  logger.debug(`Target path: ${targetPath}`);
  logger.debug(`Source path: ${source}`);

  if (fileExists(targetPath) && !force) {
    logger.warn(`File already exists: ${targetPath}`);
    logger.info('Use --force to overwrite.');
    return;
  }

  if (!fileExists(source)) {
    logger.error(`Internal template not found: ${path.basename(source)}`);
    logger.debug(`Expected at: ${source}`);
    return;
  }

  try {
    fs.copyFileSync(source, targetPath);
    logger.success(`File created: ${targetPath}`);
  } catch (error: unknown) {
    logger.error(`Failed to create ${name}`, error);
  }
};

export const runScaffold = async (options: ScaffoldOptions, deps?: ScaffoldCommandDeps) => {
  logger.debug('Scaffold command invoked with options:', options);

  let configService: ConfigService;
  if (deps?.configService) {
    configService = deps.configService;
  } else {
    const { getContainer } = await import('../services/container');
    configService = getContainer().configService;
  }
  const config = configService.getConfig();

  // Validate --template value if provided
  const validTemplates: TemplateType[] = ['all', 'config', 'chain', 'manifest'];
  if (options.template && !validTemplates.includes(options.template)) {
    logger.error(
      `Invalid --template value: "${options.template}". Must be: ${validTemplates.join(', ')}`
    );
    process.exit(1);
  }

  // Interactive mode if no template specified
  if (!options.template) {
    const shouldContinue = await handleInteractiveMode(options);
    if (!shouldContinue) return;
  }

  // Resolve output configuration
  const isAllTemplates = options.template === 'all';
  const outputConfig = resolveOutputConfig(options, isAllTemplates);
  if (!outputConfig) {
    process.exit(1);
  }

  const { outDir, customFilename } = outputConfig;

  // Only validate allowedOutputDirs if --out is explicitly provided
  // When --out is not specified, scaffold writes to cwd which is always allowed
  if (options.out) {
    const allowedDirs = ensureAllowedOutputDirs(config.storage.paths.allowedOutputDirs);
    const sampleName =
      customFilename ||
      (options.template === 'chain'
        ? CHAIN_CONFIG_FILENAME
        : options.template === 'manifest'
          ? 'manifest.yml'
          : CONFIG_FILENAME);
    await assertAllowedOutputPath(getPathModule(outDir).join(outDir, sampleName), allowedDirs);
  }

  // Ensure output directory exists
  try {
    ensureDir(outDir);
  } catch (error: unknown) {
    logger.error(`Failed to create output directory: ${outDir}`, error);
    process.exit(1);
  }

  // Scaffold files based on template
  const force = options.force ?? false;

  const templateActions: Record<string, () => void> = {
    all: () => {
      scaffoldFile(INTERNAL_CONFIG_PATH, CONFIG_FILENAME, outDir, customFilename, force);
      scaffoldFile(
        INTERNAL_CHAIN_CONFIG_PATH,
        CHAIN_CONFIG_FILENAME,
        outDir,
        customFilename,
        force
      );
      scaffoldFile(INTERNAL_MANIFEST_PATH, 'manifest.yml', outDir, customFilename, force);
    },
    config: () =>
      scaffoldFile(INTERNAL_CONFIG_PATH, CONFIG_FILENAME, outDir, customFilename, force),
    chain: () =>
      scaffoldFile(
        INTERNAL_CHAIN_CONFIG_PATH,
        CHAIN_CONFIG_FILENAME,
        outDir,
        customFilename,
        force
      ),
    manifest: () =>
      scaffoldFile(INTERNAL_MANIFEST_PATH, 'manifest.yml', outDir, customFilename, force),
  };

  const action = options.template ? templateActions[options.template] : undefined;
  action?.();
};

export const scaffoldCommand = new Command('scaffold')
  .description('Generate default configuration, chain template, or manifest files')
  .option('--force', 'Overwrite existing files')
  .option('--template <name>', 'Template to generate: all, config, chain, or manifest')
  .option('--out <path>', 'Output directory or file path (for single template)')
  .action(async (options) => {
    await runScaffold(options);
  });
