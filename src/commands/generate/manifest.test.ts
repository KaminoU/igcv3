import yaml from 'js-yaml';
import * as manifestModule from './manifest';
import { DEFAULT_CONFIG } from '../../config/defaults';
import type { AppConfig } from '../../config/schema';

jest.mock('../../utils/file', () => ({
  fileExists: jest.fn(),
  readTextFile: jest.fn(),
}));
jest.mock('js-yaml');

const { fileExists, readTextFile } = jest.requireMock('../../utils/file');

const baseConfig = (): AppConfig => JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as AppConfig;

describe('manifest processing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('throws when manifest file is missing', async () => {
    fileExists.mockReturnValue(false);

    const config = baseConfig();
    await expect(
      manifestModule.processManifest('missing.yml', {}, config, jest.fn())
    ).rejects.toThrow('Manifest file not found');
  });

  test('throws when manifest validation fails', async () => {
    fileExists.mockReturnValue(true);
    readTextFile.mockReturnValue('mock');
    (yaml.load as jest.Mock).mockReturnValue([{ cn: 123 }]);

    const config = baseConfig();
    await expect(
      manifestModule.processManifest('manifest.yml', {}, config, jest.fn())
    ).rejects.toThrow('Invalid manifest file');
  });

  test('processes each manifest item', async () => {
    fileExists.mockReturnValue(true);
    readTextFile.mockReturnValue('mock');
    (yaml.load as jest.Mock).mockReturnValue([
      { cn: 'example.com', preset: 'web-standard' },
      { cn: 'api.example.com', preset: 'web-standard' },
    ]);

    const config = baseConfig();
    const generateAndSave = jest.fn().mockResolvedValue(undefined);
    const spy = jest.spyOn(manifestModule, 'processManifestItem');

    await manifestModule.processManifest('manifest.yml', {}, config, generateAndSave);

    expect(spy).toHaveBeenCalledTimes(2);
    expect(generateAndSave).toHaveBeenCalledTimes(2);
  });
});

describe('manifest key algorithm support', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('processes RSA manifest item with correct key config', async () => {
    fileExists.mockReturnValue(true);
    readTextFile.mockReturnValue('mock');
    (yaml.load as jest.Mock).mockReturnValue([
      {
        cn: 'rsa.example.com',
        preset: 'web-standard',
        key: { algo: 'rsa', size: 4096 },
      },
    ]);

    const config = baseConfig();
    const generateAndSave = jest.fn().mockResolvedValue(undefined);

    await manifestModule.processManifest('manifest.yml', {}, config, generateAndSave);

    expect(generateAndSave).toHaveBeenCalledTimes(1);
    const calledConfig = generateAndSave.mock.calls[0][1] as AppConfig;
    expect(calledConfig.pki.keys.algo).toBe('rsa');
    if (calledConfig.pki.keys.algo === 'rsa') {
      expect(calledConfig.pki.keys.size).toBe(4096);
    }
  });

  test('processes ECDSA P-256 manifest item with correct key config', async () => {
    fileExists.mockReturnValue(true);
    readTextFile.mockReturnValue('mock');
    (yaml.load as jest.Mock).mockReturnValue([
      {
        cn: 'ecdsa.example.com',
        preset: 'web-standard',
        key: { algo: 'ecdsa', curve: 'P-256' },
      },
    ]);

    const config = baseConfig();
    const generateAndSave = jest.fn().mockResolvedValue(undefined);

    await manifestModule.processManifest('manifest.yml', {}, config, generateAndSave);

    expect(generateAndSave).toHaveBeenCalledTimes(1);
    const calledConfig = generateAndSave.mock.calls[0][1] as AppConfig;
    expect(calledConfig.pki.keys.algo).toBe('ecdsa');
    if (calledConfig.pki.keys.algo === 'ecdsa') {
      expect(calledConfig.pki.keys.curve).toBe('P-256');
    }
  });

  test('processes ECDSA P-384 manifest item with correct key config', async () => {
    fileExists.mockReturnValue(true);
    readTextFile.mockReturnValue('mock');
    (yaml.load as jest.Mock).mockReturnValue([
      {
        cn: 'ecdsa384.example.com',
        preset: 'web-standard',
        key: { algo: 'ecdsa', curve: 'P-384' },
      },
    ]);

    const config = baseConfig();
    const generateAndSave = jest.fn().mockResolvedValue(undefined);

    await manifestModule.processManifest('manifest.yml', {}, config, generateAndSave);

    expect(generateAndSave).toHaveBeenCalledTimes(1);
    const calledConfig = generateAndSave.mock.calls[0][1] as AppConfig;
    expect(calledConfig.pki.keys.algo).toBe('ecdsa');
    if (calledConfig.pki.keys.algo === 'ecdsa') {
      expect(calledConfig.pki.keys.curve).toBe('P-384');
    }
  });

  test('processes ECDSA P-521 manifest item with correct key config', async () => {
    fileExists.mockReturnValue(true);
    readTextFile.mockReturnValue('mock');
    (yaml.load as jest.Mock).mockReturnValue([
      {
        cn: 'ecdsa521.example.com',
        preset: 'web-standard',
        key: { algo: 'ecdsa', curve: 'P-521' },
      },
    ]);

    const config = baseConfig();
    const generateAndSave = jest.fn().mockResolvedValue(undefined);

    await manifestModule.processManifest('manifest.yml', {}, config, generateAndSave);

    expect(generateAndSave).toHaveBeenCalledTimes(1);
    const calledConfig = generateAndSave.mock.calls[0][1] as AppConfig;
    expect(calledConfig.pki.keys.algo).toBe('ecdsa');
    if (calledConfig.pki.keys.algo === 'ecdsa') {
      expect(calledConfig.pki.keys.curve).toBe('P-521');
    }
  });

  test('processes Ed25519 manifest item with correct key config', async () => {
    fileExists.mockReturnValue(true);
    readTextFile.mockReturnValue('mock');
    (yaml.load as jest.Mock).mockReturnValue([
      {
        cn: 'ed25519.example.com',
        preset: 'web-standard',
        key: { algo: 'ed25519' },
      },
    ]);

    const config = baseConfig();
    const generateAndSave = jest.fn().mockResolvedValue(undefined);

    await manifestModule.processManifest('manifest.yml', {}, config, generateAndSave);

    expect(generateAndSave).toHaveBeenCalledTimes(1);
    const calledConfig = generateAndSave.mock.calls[0][1] as AppConfig;
    expect(calledConfig.pki.keys.algo).toBe('ed25519');
  });

  test('processes mixed algorithm manifest items', async () => {
    fileExists.mockReturnValue(true);
    readTextFile.mockReturnValue('mock');
    (yaml.load as jest.Mock).mockReturnValue([
      { cn: 'rsa.example.com', key: { algo: 'rsa', size: 2048 } },
      { cn: 'ecdsa.example.com', key: { algo: 'ecdsa', curve: 'P-256' } },
      { cn: 'ed25519.example.com', key: { algo: 'ed25519' } },
    ]);

    const config = baseConfig();
    const generateAndSave = jest.fn().mockResolvedValue(undefined);

    await manifestModule.processManifest('manifest.yml', {}, config, generateAndSave);

    expect(generateAndSave).toHaveBeenCalledTimes(3);

    // Check RSA config
    const rsaConfig = generateAndSave.mock.calls[0][1] as AppConfig;
    expect(rsaConfig.pki.keys.algo).toBe('rsa');
    if (rsaConfig.pki.keys.algo === 'rsa') {
      expect(rsaConfig.pki.keys.size).toBe(2048);
    }

    // Check ECDSA config
    const ecdsaConfig = generateAndSave.mock.calls[1][1] as AppConfig;
    expect(ecdsaConfig.pki.keys.algo).toBe('ecdsa');
    if (ecdsaConfig.pki.keys.algo === 'ecdsa') {
      expect(ecdsaConfig.pki.keys.curve).toBe('P-256');
    }

    // Check Ed25519 config
    const ed25519Config = generateAndSave.mock.calls[2][1] as AppConfig;
    expect(ed25519Config.pki.keys.algo).toBe('ed25519');
  });

  test('uses default RSA config when no key specified', async () => {
    fileExists.mockReturnValue(true);
    readTextFile.mockReturnValue('mock');
    (yaml.load as jest.Mock).mockReturnValue([
      { cn: 'default.example.com', preset: 'web-standard' },
    ]);

    const config = baseConfig();
    const generateAndSave = jest.fn().mockResolvedValue(undefined);

    await manifestModule.processManifest('manifest.yml', {}, config, generateAndSave);

    expect(generateAndSave).toHaveBeenCalledTimes(1);
    const calledConfig = generateAndSave.mock.calls[0][1] as AppConfig;
    // Should use default from config (RSA 2048)
    expect(calledConfig.pki.keys.algo).toBe('rsa');
  });
});
