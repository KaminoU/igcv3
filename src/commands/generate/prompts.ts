/**
 * CLI variable parsing and interactive prompt handling.
 * @module generate/prompts
 */

import { AppConfig, ConfigPreset } from '../../config/schema';
import { logger } from '../../utils/logger';
import { PromptUtils } from '../../utils/prompts';
import { safeRegexTest } from '../../utils/regex';
import { GenerateOptions } from './types';

// ─────────────────────────────────────────────────────────────────────────────
// CLI Variables Parsing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse CLI variables from --vars KEY=VALUE format.
 *
 * Handles:
 * - Values with spaces: `--vars PROJECT=Hello World ENV=PROD` -> {PROJECT: "Hello World", ENV: "PROD"}
 * - Spaces around '=': `--vars KEY = VALUE` -> {KEY: "VALUE"}
 * - Quoted values: `--vars "PROJECT=Hello World"` -> {PROJECT: "Hello World"}
 */
export const parseCliVariables = (vars: string[] | undefined): Record<string, string> => {
  const parsed: Record<string, string> = {};
  if (!vars || !Array.isArray(vars) || vars.length === 0) {
    return parsed;
  }

  // Pre-process: merge isolated '=' with surrounding elements
  // This handles "KEY = VALUE" -> "KEY=VALUE"
  const normalized: string[] = [];
  for (let i = 0; i < vars.length; i++) {
    const item = vars[i]!;
    if (item === '=' && normalized.length > 0 && i + 1 < vars.length) {
      const prev = normalized.pop()!;
      i++;
      const next = vars[i]!;
      normalized.push(`${prev}=${next}`);
    } else {
      normalized.push(item);
    }
  }

  let currentKey: string | null = null;
  let currentValues: string[] = [];

  const saveCurrentVariable = () => {
    if (currentKey) {
      const val = currentValues.join(' ');
      if (!val) {
        throw new Error(
          `Invalid variable format: "${currentKey}=". Expected KEY=VALUE with non-empty value.`
        );
      }
      parsed[currentKey] = val;
      logger.debug(`Parsed variable: ${currentKey}=${val}`);
    }
    currentKey = null;
    currentValues = [];
  };

  for (const item of normalized) {
    // Find '=' that's not at position 0
    const eqIndex = item.indexOf('=');

    if (eqIndex > 0) {
      // This is a new KEY=VALUE pair - save the previous one first
      saveCurrentVariable();

      const key = item.substring(0, eqIndex).trim();
      const val = item.substring(eqIndex + 1);

      if (!key) {
        throw new Error(
          `Invalid variable format: "${item}". Expected KEY=VALUE with non-empty key.`
        );
      }

      currentKey = key;
      if (val) {
        currentValues.push(val);
      }
    } else if (currentKey) {
      // Continuation of previous value (word without '=')
      currentValues.push(item);
    } else {
      // No current key and no '=' in item - invalid format
      throw new Error(
        `Invalid variable format: "${item}". Expected KEY=VALUE with non-empty key and value.`
      );
    }
  }

  // Save the last variable
  saveCurrentVariable();

  return parsed;
};

// ─────────────────────────────────────────────────────────────────────────────
// Preset Variables Handling
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Validate and prompt for preset variables.
 */
export const handlePresetVariables = async (
  preset: ConfigPreset,
  options: GenerateOptions,
  isInteractive: boolean
): Promise<Record<string, unknown>> => {
  // 1. Validate existing variables against regex and choices
  if (preset.variables) {
    for (const [key, variable] of Object.entries(preset.variables)) {
      const value = options[key] as string;
      if (value) {
        // Validate against regex pattern if defined
        if (variable.validate) {
          const result = safeRegexTest(variable.validate, value);
          if (result.error) {
            throw new Error(`Variable ${key}: ${result.error}`);
          }
          if (!result.valid) {
            throw new Error(
              `Variable ${key}="${value}" is invalid. Expected pattern: ${variable.validate}`
            );
          }
        }
        // Validate against choices if defined (for list-type variables)
        if (variable.choices && variable.choices.length > 0) {
          if (!variable.choices.includes(value)) {
            throw new Error(
              `Variable ${key}="${value}" is invalid. Allowed values: ${variable.choices.join(', ')}`
            );
          }
        }
      }
    }
  }

  // 2. Check for missing variables in non-interactive mode
  if (!isInteractive) {
    if (preset.variables) {
      const missingVars = Object.keys(preset.variables).filter(
        (key) => !options[key] && !preset.variables?.[key]?.default
      );
      if (missingVars.length > 0) {
        throw new Error(
          `Missing required variables in non-interactive mode: ${missingVars.join(', ')}`
        );
      }
    }
    return {};
  }

  // 3. Prompt for missing variables
  return PromptUtils.promptForVariables(preset, options);
};

// ─────────────────────────────────────────────────────────────────────────────
// Wizard Flows
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Handle Manual Wizard Flow for fully interactive configuration.
 */
export const handleManualWizard = async (
  config: AppConfig,
  preset: ConfigPreset,
  finalOptions: GenerateOptions
): Promise<void> => {
  const manualDetails = await PromptUtils.promptManualDetails(config.pki.defaults);

  // Merge manual details into finalOptions
  finalOptions.countryName = manualDetails.countryName;
  finalOptions.stateOrProvinceName = manualDetails.stateOrProvinceName;
  finalOptions.localityName = manualDetails.localityName;
  finalOptions.organizationName = manualDetails.organizationName;
  finalOptions.organizationalUnitName = manualDetails.organizationalUnitName;

  // Update preset/config with manual choices
  preset.validityDays = manualDetails.validityDays;
  if (manualDetails.sanInput) {
    preset.subjectAltName = {
      templates: manualDetails.sanInput.split(',').map((s) => s.trim()),
    };
  }

  // Update global config for this run (Key settings)
  // Manual flow only supports RSA for now
  config.pki.keys = {
    algo: 'rsa',
    size: manualDetails.keySize as 2048 | 4096,
    encoding: config.pki.keys.encoding,
  };
};

/**
 * Handle Standard Preset Flow with variable prompting.
 */
export const handleStandardPreset = async (
  config: AppConfig,
  preset: ConfigPreset,
  finalOptions: GenerateOptions
): Promise<GenerateOptions> => {
  const isInteractive = config.pki.interactive !== false;
  const variableAnswers = await handlePresetVariables(preset, finalOptions, isInteractive);
  return { ...finalOptions, ...variableAnswers };
};
