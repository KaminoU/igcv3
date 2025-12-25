import fs from 'fs';
import yaml from 'js-yaml';
import os from 'os';
import path from 'path';
import { ConfigService } from './service';
import { resetContainer } from '../services/container';
import { logger, LogLevel } from '../utils/logger';

// Mock fs and yaml
jest.mock('fs');
jest.mock('js-yaml');

// ─────────────────────────────────────────────────────────────────────────────
// Test Config Paths
// ─────────────────────────────────────────────────────────────────────────────
// Internal config is in src/config/ (same directory as this test)
const INTERNAL_CONFIG = path.join(__dirname, 'igcv3.conf.yml');
const CWD_CONFIG = path.join(process.cwd(), 'igcv3.conf.yml');
const SYSTEM_CONFIG = path.join('/etc', 'igcv3', 'igcv3.conf.yml');
const USER_CONFIG = path.join(os.homedir(), '.config', 'igcv3', 'igcv3.conf.yml');

/**
 * Helper to check if a path is a system config path that should be blocked in tests.
 * This prevents tests from accidentally matching real system/user config files.
 */
function isSystemConfigPath(p: string): boolean {
  const normalizedPath = path.normalize(p);
  const blockedPaths = [path.normalize(SYSTEM_CONFIG), path.normalize(USER_CONFIG)];
  return blockedPaths.some((blocked) => normalizedPath === blocked);
}

/**
 * Helper to check if a path is the internal config file.
 */
function isInternalConfig(p: string): boolean {
  return path.normalize(p) === path.normalize(INTERNAL_CONFIG);
}

/**
 * Helper to check if a path is the CWD config file.
 */
function isCwdConfig(p: string): boolean {
  return path.normalize(p) === path.normalize(CWD_CONFIG);
}

const getFsPromisesMock = (): { readFile: jest.Mock; stat: jest.Mock } => {
  const fsAny = fs as unknown as { promises?: { readFile?: jest.Mock; stat?: jest.Mock } };
  if (!fsAny.promises) {
    fsAny.promises = { readFile: jest.fn(), stat: jest.fn() };
  }
  if (!fsAny.promises.readFile) {
    fsAny.promises.readFile = jest.fn();
  }
  if (!fsAny.promises.stat) {
    fsAny.promises.stat = jest.fn();
  }
  return { readFile: fsAny.promises.readFile, stat: fsAny.promises.stat };
};

const mockFileExists = (predicate: (p: string) => boolean): void => {
  const { stat } = getFsPromisesMock();
  stat.mockImplementation(async (p: string) => {
    if (predicate(p)) {
      return {} as fs.Stats;
    }
    const err = new Error('ENOENT') as NodeJS.ErrnoException;
    err.code = 'ENOENT';
    throw err;
  });
};

describe('ConfigService', () => {
  // Reset container before each test to get fresh instances
  beforeEach(() => {
    resetContainer();
    jest.clearAllMocks();

    // Default mock: block all config files to prevent reading real files
    // Individual tests will override this as needed
    mockFileExists((p: string) => {
      // By default, block all config files in tests
      if (isSystemConfigPath(p)) return false;
      if (isInternalConfig(p)) return false;
      if (isCwdConfig(p)) return false;
      return false;
    });

    // Default mock for yaml.load: return null to skip loading
    // Individual tests will override this as needed
    (yaml.load as jest.Mock).mockReturnValue(null);

    // Default mock for fs.promises.readFile: return empty string
    const { readFile } = getFsPromisesMock();
    readFile.mockResolvedValue('');
  });

  test('should load hardcoded defaults if no internal file found', async () => {
    mockFileExists(() => false);

    const service = new ConfigService({ isTest: true });
    await service.loadConfig();
    const config = service.getConfig();

    expect(config.pki.defaults.countryName).toBe('FR'); // From defaults.ts
    expect(fs.promises.stat).toHaveBeenCalled();
  });

  test('should load internal default YAML if present', async () => {
    // Mock internal file existence (only match internal config, exclude system paths)
    mockFileExists((p: string) => {
      if (isSystemConfigPath(p)) return false;
      return isInternalConfig(p);
    });

    // Mock file content
    (fs.promises.readFile as jest.Mock).mockResolvedValue(
      'pki:\n  defaults:\n    countryName: "US"'
    );

    // Mock yaml parsing
    (yaml.load as jest.Mock).mockReturnValue({
      pki: { defaults: { countryName: 'US' } },
    });

    const service = new ConfigService({ isTest: true });
    await service.loadConfig();
    const config = service.getConfig();

    expect(config.pki.defaults.countryName).toBe('US');
  });

  test('should cascade configurations correctly', async () => {
    // Setup: Internal file exists, CWD file exists (exclude system paths)
    mockFileExists((p: string) => {
      if (isSystemConfigPath(p)) return false;
      if (isInternalConfig(p)) return true;
      if (isCwdConfig(p)) return true;
      return false;
    });

    (fs.promises.readFile as jest.Mock).mockImplementation(async (p: string) => {
      if (isInternalConfig(p)) return 'pki:\n  defaults:\n    organizationName: "DefaultOrg"';
      if (isCwdConfig(p)) return 'pki:\n  defaults:\n    organizationName: "LocalOrg"';
      return '';
    });

    (yaml.load as jest.Mock).mockImplementation((content: string) => {
      if (content.includes('DefaultOrg'))
        return { pki: { defaults: { organizationName: 'DefaultOrg' } } };
      if (content.includes('LocalOrg'))
        return { pki: { defaults: { organizationName: 'LocalOrg' } } };
      return {};
    });

    const service = new ConfigService({ isTest: true });
    await service.loadConfig(); // Trigger cascade

    const config = service.getConfig();
    expect(config.pki.defaults.organizationName).toBe('LocalOrg');
  });

  test('should override lower priority config with higher priority', async () => {
    // Setup: Internal file has INFO, Local file has SILENT (exclude system paths)
    mockFileExists((p: string) => {
      if (isSystemConfigPath(p)) return false;
      if (isInternalConfig(p)) return true;
      if (isCwdConfig(p)) return true;
      return false;
    });

    (fs.promises.readFile as jest.Mock).mockImplementation(async (p: string) => {
      if (isInternalConfig(p)) return 'logging:\n  level: "info"';
      if (isCwdConfig(p)) return 'logging:\n  level: "silent"';
      return '';
    });

    (yaml.load as jest.Mock).mockImplementation((content: string) => {
      if (content.includes('info')) return { logging: { level: 'info' } };
      if (content.includes('silent')) return { logging: { level: 'silent' } };
      return {};
    });

    const service = new ConfigService({ isTest: true });
    await service.loadConfig();

    const config = service.getConfig();
    expect(config.logging.level).toBe('silent');
  });

  test('should have interactive flag set to true by default', async () => {
    mockFileExists(() => false);
    const service = new ConfigService({ isTest: true });
    await service.loadConfig();
    const config = service.getConfig();
    expect(config.pki.interactive).toBe(true);
  });

  test('should allow disabling interactive mode via config', async () => {
    mockFileExists((p: string) => {
      if (isSystemConfigPath(p)) return false;
      return isInternalConfig(p);
    });
    (fs.promises.readFile as jest.Mock).mockResolvedValue('pki:\n  interactive: false');
    (yaml.load as jest.Mock).mockReturnValue({ pki: { interactive: false } });

    const service = new ConfigService({ isTest: true });
    await service.loadConfig();
    const config = service.getConfig();
    expect(config.pki.interactive).toBe(false);
  });

  test('should prefer custom config path and update loaded config path', async () => {
    const customConfig = path.join(process.cwd(), 'custom.conf.yml');

    mockFileExists((p: string) => {
      if (isSystemConfigPath(p)) return false;
      return isInternalConfig(p) || p === customConfig;
    });

    (fs.promises.readFile as jest.Mock).mockImplementation(async (p: string) => {
      if (isInternalConfig(p)) return 'logging:\n  level: "info"';
      if (p === customConfig) return 'logging:\n  level: "debug"';
      return '';
    });

    (yaml.load as jest.Mock).mockImplementation((content: string) => {
      if (content.includes('info')) return { logging: { level: 'info' } };
      if (content.includes('debug')) return { logging: { level: 'debug' } };
      return {};
    });

    const service = new ConfigService({ isTest: true });
    await service.loadConfig(customConfig);
    const config = service.getConfig();

    expect(config.logging.level).toBe('debug');
    expect(service.getConfigPath()).toBe(customConfig);
  });

  test('should replace presets when mergePresets=false', async () => {
    const customConfig = path.join(process.cwd(), 'custom-presets.yml');

    mockFileExists((p: string) => {
      if (isSystemConfigPath(p)) return false;
      return isInternalConfig(p) || p === customConfig;
    });

    (fs.promises.readFile as jest.Mock).mockImplementation(async (p: string) => {
      if (isInternalConfig(p)) return 'presets:\n  foo:\n    description: "Foo"';
      if (p === customConfig)
        return 'pki:\n  mergePresets: false\npresets:\n  bar:\n    description: "Bar"';
      return '';
    });

    (yaml.load as jest.Mock).mockImplementation((content: string) => {
      if (content.includes('Foo')) return { presets: { foo: { description: 'Foo' } } };
      if (content.includes('Bar'))
        return { pki: { mergePresets: false }, presets: { bar: { description: 'Bar' } } };
      return {};
    });

    const service = new ConfigService({ isTest: true });
    await service.loadConfig(customConfig);
    const config = service.getConfig();

    expect(Object.keys(config.presets)).toEqual(['bar']);
    expect(config.presets.bar?.description).toBe('Bar');
  });

  test('should configure logger from logging settings', async () => {
    const customConfig = path.join(process.cwd(), 'custom-logger.yml');
    const configureSpy = jest.spyOn(logger, 'configure');

    mockFileExists((p: string) => {
      if (isSystemConfigPath(p)) return false;
      return p === customConfig;
    });

    (fs.promises.readFile as jest.Mock).mockImplementation(async (p: string) => {
      if (p === customConfig) return 'logging:\n  level: "debug"\n  showIcons: false';
      return '';
    });

    (yaml.load as jest.Mock).mockReturnValue({
      logging: { level: 'debug', showIcons: false },
    });

    const service = new ConfigService({ isTest: true });
    await service.loadConfig(customConfig);

    expect(configureSpy).toHaveBeenCalledWith(
      expect.objectContaining({ level: LogLevel.DEBUG, showIcons: false })
    );
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Tests for Fix #6: Config Merge Helpers (shallowMerge, deepMerge)
  // ─────────────────────────────────────────────────────────────────────────────

  describe('Config Merge Helpers (Fix #6)', () => {
    test('should perform shallow merge correctly', async () => {
      mockFileExists((p: string) => {
        if (isSystemConfigPath(p)) return false;
        if (isInternalConfig(p)) return true;
        if (isCwdConfig(p)) return true;
        return false;
      });

      // Internal config: logging level = debug, showTimestamp = true
      // Local config: logging level = info (override)
      (fs.promises.readFile as jest.Mock).mockImplementation(async (p: string) => {
        if (isInternalConfig(p)) return 'logging:\n  level: "debug"\n  showTimestamp: true';
        if (isCwdConfig(p)) return 'logging:\n  level: "info"';
        return '';
      });

      (yaml.load as jest.Mock).mockImplementation((content: string) => {
        if (content.includes('debug')) return { logging: { level: 'debug', showTimestamp: true } };
        if (content.includes('info')) return { logging: { level: 'info' } };
        return {};
      });

      const service = new ConfigService({ isTest: true });
      await service.loadConfig();
      const config = service.getConfig();

      // Shallow merge preserves showTimestamp from base, overrides level
      expect(config.logging.level).toBe('info');
      expect(config.logging.showTimestamp).toBe(true);
    });

    test('should perform deep merge for nested config sections', async () => {
      mockFileExists((p: string) => {
        if (isSystemConfigPath(p)) return false;
        if (isInternalConfig(p)) return true;
        if (isCwdConfig(p)) return true;
        return false;
      });

      // Internal: pki.defaults.countryName = FR, pki.keys.algo = rsa
      // Local: pki.defaults.organizationName = TestOrg
      (fs.promises.readFile as jest.Mock).mockImplementation(async (p: string) => {
        if (isInternalConfig(p))
          return 'pki:\n  defaults:\n    countryName: "FR"\n  keys:\n    algo: "rsa"\n    size: 2048';
        if (isCwdConfig(p)) return 'pki:\n  defaults:\n    organizationName: "TestOrg"';
        return '';
      });

      (yaml.load as jest.Mock).mockImplementation((content: string) => {
        if (content.includes('FR'))
          return { pki: { defaults: { countryName: 'FR' }, keys: { algo: 'rsa', size: 2048 } } };
        if (content.includes('TestOrg'))
          return { pki: { defaults: { organizationName: 'TestOrg' } } };
        return {};
      });

      const service = new ConfigService({ isTest: true });
      await service.loadConfig();
      const config = service.getConfig();

      // Deep merge preserves nested defaults.countryName and adds organizationName
      expect(config.pki.defaults.countryName).toBe('FR');
      expect(config.pki.defaults.organizationName).toBe('TestOrg');
      expect(config.pki.keys.algo).toBe('rsa');
    });

    test('should merge multiple config levels correctly', async () => {
      mockFileExists((p: string) => {
        if (isSystemConfigPath(p)) return false;
        if (isInternalConfig(p)) return true;
        if (isCwdConfig(p)) return true;
        return false;
      });

      // Internal: logging.level = debug, ui.showBanner = true
      // Local: logging.level = info (override), limits.maxChainDepth = 10 (new value)
      (fs.promises.readFile as jest.Mock).mockImplementation(async (p: string) => {
        if (isInternalConfig(p)) return 'logging:\n  level: "debug"\nui:\n  showBanner: true';
        if (isCwdConfig(p)) return 'logging:\n  level: "info"\nlimits:\n  maxChainDepth: 10';
        return '';
      });

      (yaml.load as jest.Mock).mockImplementation((content: string) => {
        if (content.includes('debug'))
          return { logging: { level: 'debug' }, ui: { showBanner: true } };
        if (content.includes('info'))
          return { logging: { level: 'info' }, limits: { maxChainDepth: 10 } };
        return {};
      });

      const service = new ConfigService({ isTest: true });
      await service.loadConfig();
      const config = service.getConfig();

      // Verify all merge levels work correctly
      expect(config.logging.level).toBe('info'); // Overridden
      expect(config.ui?.showBanner).toBe(true); // Preserved from internal
      expect(config.limits.maxChainDepth).toBe(10); // New value from local
    });
  });
});
