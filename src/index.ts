#!/usr/bin/env node
/**
 * igcv3 CLI Entry Point - Composition Root
 *
 * This is the main entry point and composition root for the igcv3 CLI.
 * All service dependencies are wired here via the service container.
 *
 * @module index
 */

import { Command, Option } from 'commander';
import inquirer from 'inquirer';
import packageJson from '../package.json';
import { handleEscInterrupt } from './utils/interrupted-prompt';
import { bundleCommand, runBundle } from './commands/bundle';
import { generateCommand, runGenerate } from './commands/generate';
import { getCommand, runGet } from './commands/get';
import { inspectCommand, runInspect } from './commands/inspect';
import { runScaffold, scaffoldCommand } from './commands/scaffold';
import { createServiceContainer, setContainer } from './services/container';
import { printBanner } from './utils/banner';
import { StyledHelp } from './utils/help';
import { logger, LogLevel } from './utils/logger';
import { showSystemInfo } from './utils/system-info';

const program = new Command();
const container = createServiceContainer();
setContainer(container);

program.createHelp = () => new StyledHelp();

program.addCommand(scaffoldCommand);
program.addCommand(generateCommand);
program.addCommand(getCommand);
program.addCommand(bundleCommand);
program.addCommand(inspectCommand);
// Apply StyledHelp to all subcommands
program.commands.forEach((cmd) => {
  cmd.createHelp = () => new StyledHelp();
});

program
  .name('igcv3')
  .description('Interactive Certificate Generator v3 (Node.js/TypeScript)')
  .version(packageJson.version, '-v, --version')
  .option('-c, --config <path>', 'Path to custom configuration file')
  .option('-d, --debug', 'Enable verbose debugging output')
  .option('-s, --silent', 'Suppress banner and non-essential output')
  .option('-i, --info', 'Show application information')
  .addOption(
    new Option('-l, --log-level <level>', 'Set log level').choices([
      'debug',
      'info',
      'warn',
      'error',
      'silent',
    ])
  )
  .hook('preAction', async (thisCommand, actionCommand) => {
    const opts = {
      ...thisCommand.opts(),
      ...actionCommand.opts(),
    };

    // 1. Load Configuration via DI container
    await container.configService.loadConfig(opts.config);
    const config = container.configService.getConfig();

    // 2. Determine Log Level
    const currentLevel = logger.getLevel();
    const level = logger.resolveLogLevel(opts, currentLevel);
    logger.setLevel(level);

    // 3. Configure Logger & Banner
    if (level === LogLevel.DEBUG) {
      logger.configure({ showTimestamp: true });
    }

    // Only print banner if NOT in help mode (help handles its own banner)
    // Also suppress banner for scriptable output modes (--json, --match-only)
    const isHelp = process.argv.includes('--help') || process.argv.includes('-h');
    const isScriptableOutput = opts.json || opts.matchOnly;
    if (!isHelp && !isScriptableOutput) {
      printBanner(config);
    }

    logger.debug(`Log level set to: ${LogLevel[level]}`);
    if (opts.config) {
      logger.debug(`Custom config loaded from: ${opts.config}`);
    }
  });

program.action(async (options) => {
  if (options.info) {
    const configPath = container.configService.getConfigPath() || 'Default (Internal)';
    showSystemInfo(configPath);
    return;
  }

  // If no command is provided, launch interactive menu
  let action: string;
  try {
    const answer = await inquirer.prompt([
      {
        type: 'list',
        name: 'action',
        message: 'What would you like to do?',
        pageSize: 10,
        loop: false,
        choices: [
          { name: '✨ Generate a new CSR (Certificate Signing Request)', value: 'generate' },
          { name: '🔍 Inspect a Certificate/CSR', value: 'inspect' },
          { name: '🌍 Get Certificate from URL', value: 'get' },
          { name: '📦 Create Certificate Bundle', value: 'bundle' },
          { name: '🛠️ Scaffold Configuration Files', value: 'scaffold' },
          new inquirer.Separator(),
          { name: '🚪 Exit', value: 'exit' },
        ],
      },
    ]);
    action = answer.action;
  } catch (error: unknown) {
    // Menu principal avec EXIT explicite → sortie silencieuse
    if (handleEscInterrupt(error)) {
      process.exit(0);
    }
    throw error;
  }

  // Get container for dependency injection
  const deps = {
    configService: container.configService,
    pkiService: container.pkiService,
  };

  const actionHandlers: Record<string, () => Promise<void>> = {
    generate: () => runGenerate(undefined, {}, deps),
    inspect: async () => {
      try {
        await runInspect(undefined, {}, { configService: container.configService });
      } catch (error: unknown) {
        if (handleEscInterrupt(error, 'Inspection cancelled.')) return;
        throw error;
      }
    },
    get: async () => {
      let url: string;
      try {
        const answer = await inquirer.prompt([
          {
            type: 'input',
            name: 'url',
            message: 'URL or Hostname (e.g. google.com):',
            validate: (input: string) => (input ? true : 'URL is required'),
          },
        ]);
        url = answer.url;
      } catch (error: unknown) {
        if (handleEscInterrupt(error, 'Certificate fetch cancelled.')) return;
        throw error;
      }
      await runGet(url, { chain: true }, { configService: container.configService });
    },
    bundle: () => runBundle(undefined, {}, { configService: container.configService }),
    scaffold: () => runScaffold({}, { configService: container.configService }),
    exit: async () => {
      logger.info('Goodbye! 👋');
      process.exit(0);
    },
  };

  const handler = actionHandlers[action];
  if (handler) await handler();
});
program.parseAsync(process.argv).catch((error: unknown) => {
  // Clean error display for known/expected errors
  if (error instanceof Error) {
    logger.error(error.message);
    // Show stack trace only in debug mode for unexpected errors
    if (logger.getLevel() === LogLevel.DEBUG && error.stack) {
      logger.debug(error.stack);
    }
  } else {
    logger.error(String(error));
  }
  process.exit(1);
});
