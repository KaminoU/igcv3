import fs from 'fs';
import yaml from 'js-yaml';
import os from 'os';
import path from 'path';
import { z } from 'zod';
import { getErrorMessage } from '../utils/errors';
import { logger, LogLevel } from '../utils/logger';
import { CONFIG_FILENAME, INTERNAL_CONFIG_PATH, SYSTEM_CONFIG_PATH } from './constants';
import { DEFAULT_CONFIG } from './defaults';
import { AppConfig } from './schema';
import { AppConfigSchema } from './validation';

/**
 * Inferred partial type from Zod schema for type-safe config merging.
 */
type DeepPartialAppConfig = z.infer<ReturnType<typeof AppConfigSchema.deepPartial>>;

/**
 * Configuration service for loading and managing application settings.
 *
 * @remarks
 * Uses dependency injection pattern. Instantiate via composition root or directly.
 * The service loads configuration from multiple sources in cascading order:
 * 1. Internal defaults (hardcoded)
 * 2. System config (/etc/igcv3/igcv3.conf.yml)
 * 3. User config (~/.config/igcv3/igcv3.conf.yml)
 * 4. Local config (./igcv3.conf.yml)
 * 5. Custom config file (--config path)
 *
 * @example
 * ```typescript
 * const configService = new ConfigService();
 * await configService.loadConfig('./custom-config.yml');
 * const config = configService.getConfig();
 * ```
 */
export interface ConfigServiceOptions {
  isTest?: boolean;
}

export class ConfigService {
  private config: AppConfig;
  private loadedConfigPath: string | null = null;
  private readonly isTestEnv: boolean;
  private internalConfigLoaded = false;

  /**
   * Creates an instance of ConfigService.
   * Initializes with default configuration and loads internal defaults.
   */
  constructor(options: ConfigServiceOptions = {}) {
    // 1. Start with hardcoded safety net
    this.config = { ...DEFAULT_CONFIG };
    this.isTestEnv = options.isTest ?? false;

    // 2. Internal defaults are loaded on demand in loadConfig.
  }

  /**
   * Load internal default configuration from bundled YAML file.
   * Uses Zod validation with type-safe parsing.
   */
  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.promises.stat(filePath);
      return true;
    } catch (error: unknown) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') {
        return false;
      }
      throw error;
    }
  }

  private async loadInternalConfig(): Promise<void> {
    if (this.internalConfigLoaded) return;
    this.internalConfigLoaded = true;
    if (await this.fileExists(INTERNAL_CONFIG_PATH)) {
      try {
        const fileContent = await fs.promises.readFile(INTERNAL_CONFIG_PATH, 'utf8');
        const parsed = yaml.load(fileContent);

        // Skip validation if parsed content is null/undefined/empty
        if (!parsed || (typeof parsed === 'object' && Object.keys(parsed).length === 0)) {
          return;
        }

        const result = AppConfigSchema.deepPartial().safeParse(parsed);

        if (!result.success) {
          // Don't log warnings during tests to avoid polluting test output
          if (!this.isTestEnv) {
            logger.warn(`Internal config validation failed: ${result.error.message}`);
          }
          return;
        }

        // Type-safe: result.data is already typed as DeepPartialAppConfig
        this.mergeConfigTypeSafe(result.data);
        // Note: We don't log here because Logger might not be configured yet
      } catch (error: unknown) {
        logger.warn(`[CONFIG] Failed to load internal default config: ${getErrorMessage(error)}`);
      }
    }
  }

  public getConfig(): AppConfig {
    return this.config;
  }

  public getConfigPath(): string | null {
    return this.loadedConfigPath;
  }

  /**
   * Load configuration from multiple sources in cascading order.
   * 1. Internal Defaults (loaded once before cascade)
   * 2. System Config (/etc/igcv3/igcv3.conf.yml)
   * 3. User Config (~/.config/igcv3/igcv3.conf.yml)
   * 4. Local Config (./igcv3.conf.yml)
   * 5. Custom Config File (--config path)
   */
  public async loadConfig(customPath?: string): Promise<void> {
    await this.loadInternalConfig();

    const configLocations = [
      SYSTEM_CONFIG_PATH,
      path.join(os.homedir(), '.config', 'igcv3', CONFIG_FILENAME),
      path.join(process.cwd(), CONFIG_FILENAME),
    ];

    if (customPath) {
      configLocations.push(customPath);
    }

    for (const location of configLocations) {
      if (await this.loadConfigFile(location)) {
        this.loadedConfigPath = location;
      }
    }

    this.applyLoggingConfig();
  }

  /**
   * Load configuration from a file with Zod validation.
   * @param filePath - Path to the configuration file
   * @returns True if the file was loaded successfully
   */
  private async loadConfigFile(filePath: string): Promise<boolean> {
    if (!(await this.fileExists(filePath))) return false;

    try {
      const fileContent = await fs.promises.readFile(filePath, 'utf8');
      const parsed = yaml.load(fileContent);

      const result = AppConfigSchema.deepPartial().safeParse(parsed);

      if (!result.success) {
        logger.warn(`Config validation failed for ${filePath}: ${result.error.message}`);
        return false;
      }

      // Type-safe: result.data is already typed as DeepPartialAppConfig
      this.mergeConfigTypeSafe(result.data);
      return true;
    } catch (error: unknown) {
      logger.warn(`Failed to load config from ${filePath}: ${getErrorMessage(error)}`);
      return false;
    }
  }

  /**
   * Type-safe shallow merge helper.
   * @param base - Base object to merge into
   * @param override - Partial object to merge from (Zod-validated)
   * @returns Merged object with base type preserved
   */
  private shallowMergeTypeSafe<T extends object>(base: T, override: Partial<T> | undefined): T {
    if (!override) return base;
    return { ...base, ...override };
  }

  /**
   * Type-safe deep merge helper for nested configuration objects.
   * Uses explicit key iteration to avoid Record<string, unknown> casts.
   *
   * @typeParam T - Base type of the object being merged
   * @typeParam K - Keys of T that should be deep-merged
   * @param base - Base object to merge into
   * @param override - Partial object to merge from (Zod-validated)
   * @param nestedKeys - Keys that should be deep-merged one level
   * @returns Merged object with proper typing
   */
  private deepMergeTypeSafe<T extends object, K extends keyof T>(
    base: T,
    override: Partial<T> | undefined,
    nestedKeys: K[]
  ): T {
    if (!override) return base;

    // Start with shallow merge
    const result = { ...base };

    // Apply top-level overrides for non-nested keys
    for (const key of Object.keys(override) as (keyof T)[]) {
      if (!nestedKeys.includes(key as K)) {
        const overrideValue = override[key];
        if (overrideValue !== undefined) {
          result[key] = overrideValue as T[typeof key];
        }
      }
    }

    // Deep merge for nested objects (one level)
    for (const key of nestedKeys) {
      const baseValue = base[key];
      const overrideValue = override[key];

      if (
        overrideValue !== undefined &&
        typeof baseValue === 'object' &&
        baseValue !== null &&
        typeof overrideValue === 'object' &&
        overrideValue !== null
      ) {
        // Type-safe nested merge: spread base then override
        result[key] = { ...baseValue, ...overrideValue };
      }
    }

    return result;
  }

  /**
   * Merge UI configuration section.
   */
  private mergeUiConfig(ui: DeepPartialAppConfig['ui']): void {
    if (!ui) return;
    // Ensure ui object exists in config before updating
    if (!this.config.ui) {
      this.config.ui = { clearOnBanner: true, showBanner: true, serialFormat: 'colon' };
    }
    if (ui.clearOnBanner !== undefined) {
      this.config.ui.clearOnBanner = ui.clearOnBanner;
    }
    if (ui.showBanner !== undefined) {
      this.config.ui.showBanner = ui.showBanner;
    }
    if (ui.serialFormat !== undefined) {
      this.config.ui.serialFormat = ui.serialFormat;
    }
  }

  /**
   * Merge PKI configuration section (deep merge).
   */
  private mergePkiConfig(pki: DeepPartialAppConfig['pki']): void {
    if (!pki) return;
    this.config.pki = { ...this.config.pki };

    if (pki.defaults) {
      this.config.pki.defaults = { ...this.config.pki.defaults, ...pki.defaults };
    }
    if (pki.keys) {
      this.config.pki.keys = { ...this.config.pki.keys, ...pki.keys };
    }
    if (pki.csr) {
      this.config.pki.csr = { ...this.config.pki.csr, ...pki.csr };
    }
    if (pki.interactive !== undefined) {
      this.config.pki.interactive = pki.interactive;
    }
    if (pki.sanitizeName !== undefined) {
      this.config.pki.sanitizeName = pki.sanitizeName;
    }
    if (pki.mergePresets !== undefined) {
      this.config.pki.mergePresets = pki.mergePresets;
    }
  }

  /**
   * Merge storage configuration section (deep merge).
   */
  private mergeStorageConfig(storage: DeepPartialAppConfig['storage']): void {
    if (!storage) return;
    this.config.storage = { ...this.config.storage };

    if (storage.paths) {
      this.config.storage.paths = { ...this.config.storage.paths, ...storage.paths };
    }
    if (storage.filename) {
      this.config.storage.filename = { ...this.config.storage.filename, ...storage.filename };
    }
    if (storage.conflict) {
      this.config.storage.conflict = { ...this.config.storage.conflict, ...storage.conflict };
    }
  }

  /**
   * Merge presets configuration (conditional merge vs replace).
   */
  private mergePresetsConfig(
    presets: DeepPartialAppConfig['presets'],
    mergePresets: boolean
  ): void {
    if (!presets) return;

    if (!mergePresets) {
      // Replace mode: create new presets object
      this.config.presets = {};
    }
    // Add/override individual presets
    for (const [key, value] of Object.entries(presets)) {
      if (value !== undefined) {
        this.config.presets[key] = value as AppConfig['presets'][string];
      }
    }
  }

  /**
   * Merge new configuration into existing config using type-safe operations.
   * Uses Zod-inferred types to avoid unsafe casts.
   *
   * @param newConfig - Validated partial configuration from Zod
   */
  private mergeConfigTypeSafe(newConfig: DeepPartialAppConfig): void {
    // Simple shallow merges for flat sections
    if (newConfig.logging) {
      this.config.logging = { ...this.config.logging, ...newConfig.logging };
    }
    if (newConfig.limits) {
      this.config.limits = { ...this.config.limits, ...newConfig.limits };
    }

    // Delegate complex merges to helper methods
    this.mergeUiConfig(newConfig.ui);
    this.mergePkiConfig(newConfig.pki);
    this.mergeStorageConfig(newConfig.storage);
    this.mergePresetsConfig(newConfig.presets, newConfig.pki?.mergePresets !== false);
  }

  private applyLoggingConfig(): void {
    const { level, showIcons, showTimestamp, timestampFormat, showPid, colors, icons } =
      this.config.logging;

    logger.configure({
      level: this.mapLogLevel(level),
      showIcons,
      showTimestamp,
      timestampFormat,
      showPid,
      colors,
      icons,
    });

    logger.debug('Logger configured from settings');
  }

  private mapLogLevel(level: string): LogLevel {
    const map: Record<string, LogLevel> = {
      debug: LogLevel.DEBUG,
      info: LogLevel.INFO,
      warn: LogLevel.WARN,
      error: LogLevel.ERROR,
      silent: LogLevel.SILENT,
    };
    return map[level] ?? LogLevel.INFO;
  }
}
