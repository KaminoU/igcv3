import fs from 'fs';
import inquirer from 'inquirer';
import { AppConfig, ConfigPkiDefaults, ConfigPreset } from '../config/schema';
import { PKI_EXTENSIONS } from './file';
import { handleEscInterrupt } from './interrupted-prompt';
import { safeRegexTest } from './regex';
import { Style } from './style';

// Interface for inquirer-fuzzy-path question
export interface FuzzyPathQuestion extends inquirer.Question {
  excludePath?: (path: string) => boolean;
  itemType?: 'file' | 'directory' | 'any';
  rootPath?: string;
  suggestOnly?: boolean;
  depthLimit?: number;
}

/** Default depth limit for fuzzy path searches */
const DEFAULT_DEPTH_LIMIT = 5;

/** Standard directories to exclude from fuzzy path searches */
const EXCLUDED_DIRS = ['node_modules', '.git', '.idea', '.vscode', 'dist', 'coverage'];

export class PromptUtils {
  /**
   * Creates a filter function for fuzzy path that excludes standard directories
   * and filters files by allowed extensions.
   * @param allowedExtensions - Array of file extensions to allow (e.g., ['.pem', '.crt'])
   */
  static createPathExcludeFilter(allowedExtensions: string[]): (nodePath: string) => boolean {
    return (nodePath: string) => {
      // Exclude standard ignored folders
      if (EXCLUDED_DIRS.some((dir) => nodePath.startsWith(dir))) {
        return true;
      }

      // Check if it's a directory (must traverse) or a matching file
      try {
        // inquirer-fuzzy-path expects a sync excludePath callback.
        const stats = fs.statSync(nodePath);
        if (stats.isDirectory()) return false; // Always traverse directories

        // It's a file, check extension
        const lower = nodePath.toLowerCase();
        return !allowedExtensions.some((ext) => lower.endsWith(ext));
      } catch {
        return true; // Exclude on error
      }
    };
  }

  /**
   * Returns a filter function for inquirer-fuzzy-path to exclude non-certificate files
   * and standard ignored directories.
   */
  static getFuzzyPathExclude(): (nodePath: string) => boolean {
    return PromptUtils.createPathExcludeFilter(PKI_EXTENSIONS);
  }

  /**
   * Returns a filter function for inquirer-fuzzy-path to exclude non-key files
   * and standard ignored directories.
   */
  static getKeyPathExclude(): (nodePath: string) => boolean {
    return PromptUtils.createPathExcludeFilter(['.key']);
  }

  /**
   * Creates a FuzzyPathQuestion for selecting certificate files.
   * @param name - The answer key name
   * @param message - The prompt message to display
   */
  static createCertFileQuestion(name: string, message: string): FuzzyPathQuestion {
    return {
      type: 'fuzzypath',
      name,
      excludePath: PromptUtils.getFuzzyPathExclude(),
      itemType: 'file',
      rootPath: '.',
      message,
      suggestOnly: false,
      depthLimit: DEFAULT_DEPTH_LIMIT,
    };
  }

  /**
   * Creates a FuzzyPathQuestion for selecting private key files.
   * @param name - The answer key name
   * @param message - The prompt message to display
   */
  static createKeyFileQuestion(name: string, message: string): FuzzyPathQuestion {
    return {
      type: 'fuzzypath',
      name,
      excludePath: PromptUtils.getKeyPathExclude(),
      itemType: 'file',
      rootPath: '.',
      message,
      suggestOnly: false,
      depthLimit: DEFAULT_DEPTH_LIMIT,
    };
  }

  /**
   * Prompts user to select a file using fuzzy path search.
   * @param question - The FuzzyPathQuestion configuration
   * @returns The selected file path
   */
  static async promptFuzzyPath<T extends string = string>(question: FuzzyPathQuestion): Promise<T> {
    const answers = await inquirer.prompt<Record<string, T>>([question]);
    const result = answers[question.name as string];
    if (result === undefined) {
      throw new Error(`No answer provided for question: ${String(question.name)}`);
    }
    return result;
  }

  /**
   * Shorthand to prompt for a certificate file.
   * @param message - The prompt message
   * @returns The selected certificate file path
   */
  static async promptCertFile(message: string): Promise<string> {
    const question = PromptUtils.createCertFileQuestion('file', message);
    return PromptUtils.promptFuzzyPath(question);
  }

  /**
   * Shorthand to prompt for a private key file.
   * @param message - The prompt message
   * @returns The selected key file path
   */
  static async promptKeyFile(message: string): Promise<string> {
    const question = PromptUtils.createKeyFileQuestion('keyFile', message);
    return PromptUtils.promptFuzzyPath(question);
  }

  /**
   * Prompts the user to select a preset from the available configuration.
   */
  static async selectPreset(presets: AppConfig['presets']): Promise<string> {
    const presetChoices: Array<{ name: string; value: string } | inquirer.Separator> = Object.keys(
      presets
    ).map((key) => {
      const preset = presets[key];
      return {
        name: `${Style.green(key)} - ${Style.gray(preset?.description || '')}`,
        value: key,
      };
    });

    // Add Manual Option
    presetChoices.push(new inquirer.Separator());
    presetChoices.push({
      name: '🛠️ Manual Configuration',
      value: 'manual_wizard',
    });
    presetChoices.push({
      name: '🚪 Exit',
      value: 'exit',
    });

    try {
      const { presetName } = await inquirer.prompt([
        {
          type: 'list',
          name: 'presetName',
          message: 'Select a configuration preset:',
          choices: presetChoices,
          pageSize: 10,
        },
      ]);
      return presetName;
    } catch (error: unknown) {
      // Menu avec Exit explicite → silencieux, retourne 'exit'
      if (handleEscInterrupt(error)) return 'exit';
      throw error;
    }
  }

  /**
   * Prompts for the Common Name (CN)
   */
  static async promptForCommonName(): Promise<string> {
    const { cn } = await inquirer.prompt([
      {
        type: 'input',
        name: 'cn',
        message: 'Common Name (CN):',
        filter: (input: string) => input.trim(),
        validate: (input) => (input ? true : 'Common Name is required'),
      },
    ]);
    return cn;
  }

  /**
   * Prompts for manual certificate details
   */
  static async promptManualDetails(defaults: ConfigPkiDefaults): Promise<{
    countryName: string;
    stateOrProvinceName: string;
    localityName: string;
    organizationName: string;
    organizationalUnitName: string;
    validityDays: number;
    sanInput: string;
    keyAlgo: 'rsa';
    keySize: number;
  }> {
    const answers = await inquirer.prompt([
      {
        type: 'input',
        name: 'organizationName',
        message: 'Organization Name (O):',
        default: defaults.organizationName,
      },
      {
        type: 'input',
        name: 'organizationalUnitName',
        message: 'Organizational Unit (OU):',
        default: defaults.organizationalUnitName || 'IT',
      },
      {
        type: 'input',
        name: 'countryName',
        message: 'Country Name (C):',
        default: defaults.countryName,
        validate: (input) =>
          input.length === 2 ? true : 'Country code must be 2 characters (e.g. FR)',
      },
      {
        type: 'input',
        name: 'stateOrProvinceName',
        message: 'State or Province (ST):',
        default: defaults.stateOrProvinceName,
      },
      {
        type: 'input',
        name: 'localityName',
        message: 'Locality Name (L):',
        default: defaults.localityName,
      },
      {
        type: 'number',
        name: 'validityDays',
        message: 'Validity (Days):',
        default: defaults.validityDays,
      },
      {
        type: 'input',
        name: 'sanInput',
        message: 'Subject Alt Names (comma separated, e.g. DNS:foo.com, IP:1.2.3.4) [Optional]:',
      },
      {
        type: 'list',
        name: 'keySize',
        message: 'Key Size:',
        choices: [2048, 4096],
        default: 2048,
      },
    ]);

    return {
      ...answers,
      keyAlgo: 'rsa',
    };
  }

  /**
   * Prompts the user for variables defined in the preset, skipping those already provided.
   */
  static async promptForVariables(
    preset: ConfigPreset,
    existingOptions: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!preset.variables) return {};

    const questions = [];
    for (const [key, variable] of Object.entries(preset.variables)) {
      // Skip if already provided via CLI
      if (existingOptions[key]) continue;

      questions.push({
        type: variable.type,
        name: key,
        message: variable.message,
        choices: variable.choices,
        default: variable.default,
        filter: (input: string) => (typeof input === 'string' ? input.trim() : input),
        validate: (input: string) => {
          if (!input && !variable.default) return 'This field is required';
          if (variable.validate && input) {
            const result = safeRegexTest(variable.validate, input);
            if (result.error) return result.error;
            if (!result.valid) {
              return `Invalid format. Expected pattern: ${variable.validate}`;
            }
          }
          return true;
        },
      });
    }

    if (questions.length === 0) return {};

    return inquirer.prompt(questions);
  }
}
