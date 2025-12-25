import fs from 'fs';
import fsPromises from 'fs/promises';
import path from 'path';
import { DEFAULT_CONFIG } from '../../config/defaults';
import type { AppConfig } from '../../config/schema';
import type { GenerateOptions } from './types';
import {
  resolveExtensions,
  resolveFilename,
  resolveOutputPaths,
  resolvePreset,
  resolveSubject,
} from './resolvers';
import * as fileUtils from '../../utils/file';

jest.mock('date-fns', () => ({
  format: () => '20240101_120000',
}));

jest.mock('fs/promises', () => {
  const stat = jest.fn();
  return {
    __esModule: true,
    default: { stat },
    stat,
  };
});

jest.mock('../../utils/prompts', () => ({
  PromptUtils: {
    selectPreset: jest.fn(),
  },
}));

const { PromptUtils } = jest.requireMock('../../utils/prompts');

const TEST_ROOT = path.join(__dirname, '../../../tests/output/unit-generate');
const EXISTING_DIR = path.join(TEST_ROOT, 'existing');

const baseConfig = (): AppConfig => JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as AppConfig;

const withAllowedDirs = (config: AppConfig, allowedDirs: string[]): AppConfig => {
  const fallbackOutput = config.storage.paths.output ?? './out';
  const outputDir = allowedDirs[0] ?? fallbackOutput;
  const finalAllowedDirs = allowedDirs.length ? allowedDirs : [outputDir];

  return {
    ...config,
    storage: {
      ...config.storage,
      paths: {
        ...config.storage.paths,
        allowedOutputDirs: finalAllowedDirs,
        output: outputDir,
      },
    },
  };
};

beforeAll(() => {
  if (!fs.existsSync(TEST_ROOT)) {
    fs.mkdirSync(TEST_ROOT, { recursive: true });
  }
  if (!fs.existsSync(EXISTING_DIR)) {
    fs.mkdirSync(EXISTING_DIR, { recursive: true });
  }
});

afterAll(() => {
  if (fs.existsSync(TEST_ROOT)) {
    try {
      fs.rmSync(TEST_ROOT, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup (e.g., OneDrive locks on Windows)
    }
  }
});

describe('generate resolvers', () => {
  test('resolveSubject uses defaults and substitutes variables in OU', () => {
    const config = baseConfig();
    const options: GenerateOptions = {
      cn: 'Example.COM',
      organizationalUnitName: 'Ops-{{ENV}}',
      ENV: 'prod',
    };

    const subject = resolveSubject(options, { description: 'preset' }, config.pki.defaults);

    expect(subject.commonName).toBe('example.com');
    expect(subject.organizationalUnitName).toBe('Ops-prod');
    expect(subject.countryName).toBe('FR');
  });

  test('resolveSubject throws when CN is missing', () => {
    const config = baseConfig();
    const options: GenerateOptions = {};

    expect(() => resolveSubject(options, { description: 'preset' }, config.pki.defaults)).toThrow(
      'Common Name (CN) is required'
    );
  });

  test('resolveExtensions enforces strict CN when sanitizeName=false', () => {
    const subject = {
      commonName: 'bad name',
      countryName: 'FR',
      organizationName: 'Org',
    };
    const options: GenerateOptions = {};

    expect(() =>
      resolveExtensions(
        { description: 'preset', subjectAltName: { templates: ['DNS:{{COMMON_NAME}}'] } },
        subject,
        options,
        false
      )
    ).toThrow('contains invalid characters');
  });

  test('resolveExtensions substitutes COMMON_NAME and option variables', () => {
    const subject = {
      commonName: 'MySite',
      countryName: 'FR',
      organizationName: 'Org',
    };
    const options: GenerateOptions = { ENV: 'dev' };
    const preset = {
      description: 'preset',
      subjectAltName: { templates: ['DNS:{{COMMON_NAME}}', 'DNS:{{ENV}}.internal'] },
    };

    const extensions = resolveExtensions(preset, subject, options, true);

    expect(extensions.subjectAltName).toEqual(['DNS:mysite', 'DNS:dev.internal']);
  });

  test('resolvePreset uses prompt when no preset and no CN', async () => {
    const config = baseConfig();
    const options: GenerateOptions = {};
    PromptUtils.selectPreset.mockResolvedValue('web-standard');

    const result = await resolvePreset(options, config);

    expect(PromptUtils.selectPreset).toHaveBeenCalled();
    expect(result.presetName).toBe('web-standard');
    expect(result.preset.description).toBeDefined();
  });

  test('resolvePreset uses default preset when CN is provided', async () => {
    const config = baseConfig();
    config.pki.defaults.preset = 'web-standard';
    const options: GenerateOptions = { cn: 'example.com' };

    const result = await resolvePreset(options, config);

    expect(result.presetName).toBe(config.pki.defaults.preset);
  });

  test('resolveOutputPaths handles file path output', async () => {
    const config = withAllowedDirs(baseConfig(), [TEST_ROOT]);
    const options: GenerateOptions = { out: path.join(TEST_ROOT, 'mycert.csr') };
    const subject = { commonName: 'example.com', countryName: 'FR', organizationName: 'Org' };

    const result = await resolveOutputPaths(options, config, subject, 'web-standard');

    expect(result.outDir).toBe(path.resolve(TEST_ROOT));
    expect(result.keyPath).toBe(path.join(result.outDir, 'mycert.key'));
    expect(result.csrPath).toBe(path.join(result.outDir, 'mycert.csr'));
  });

  test('resolveOutputPaths creates directory when needed', async () => {
    const config = withAllowedDirs(baseConfig(), [TEST_ROOT]);
    const newDir = path.join(TEST_ROOT, 'new-output');
    const options: GenerateOptions = { out: newDir };
    const subject = { commonName: 'example.com', countryName: 'FR', organizationName: 'Org' };

    const fileExistsSpy = jest.spyOn(fileUtils, 'fileExistsAsync').mockResolvedValue(false);
    const ensureDirSpy = jest.spyOn(fileUtils, 'ensureDirAsync').mockResolvedValue(true);

    const result = await resolveOutputPaths(options, config, subject, 'web-standard');

    expect(result.outDir).toBe(path.resolve(newDir));
    expect(ensureDirSpy).toHaveBeenCalledWith(path.resolve(newDir));

    fileExistsSpy.mockRestore();
    ensureDirSpy.mockRestore();
  });

  test('resolveOutputPaths uses keyFile and csrFile overrides', async () => {
    const config = withAllowedDirs(baseConfig(), [TEST_ROOT]);
    const outDir = path.join(TEST_ROOT, 'custom-out');
    const options: GenerateOptions = {
      out: outDir,
      keyFile: 'custom.key',
      csrFile: 'custom.csr',
    };
    const subject = { commonName: 'example.com', countryName: 'FR', organizationName: 'Org' };

    const fileExistsSpy = jest.spyOn(fileUtils, 'fileExistsAsync').mockResolvedValue(true);
    const statMock = fsPromises.stat as jest.MockedFunction<typeof fsPromises.stat>;
    statMock.mockResolvedValue({ isDirectory: () => true } as fs.Stats);

    const result = await resolveOutputPaths(options, config, subject, 'web-standard');

    expect(result.outDir).toBe(path.resolve(outDir));
    expect(result.keyPath).toBe(path.resolve(outDir, 'custom.key'));
    expect(result.csrPath).toBe(path.resolve(outDir, 'custom.csr'));

    fileExistsSpy.mockRestore();
    statMock.mockReset();
  });

  test('resolveOutputPaths treats key file path as output basename', async () => {
    const config = withAllowedDirs(baseConfig(), [TEST_ROOT]);
    const options: GenerateOptions = { out: path.join(TEST_ROOT, 'mykey.key') };
    const subject = { commonName: 'example.com', countryName: 'FR', organizationName: 'Org' };

    const result = await resolveOutputPaths(options, config, subject, 'web-standard');

    expect(result.outDir).toBe(path.resolve(TEST_ROOT));
    expect(result.keyPath).toBe(path.join(result.outDir, 'mykey.key'));
    expect(result.csrPath).toBe(path.join(result.outDir, 'mykey.csr'));
  });

  test('resolveOutputPaths handles Windows file paths', async () => {
    const config = withAllowedDirs(baseConfig(), ['C:\\']);
    const options: GenerateOptions = { out: 'C:\\Users\\test\\mycert.csr' };
    const subject = { commonName: 'example.com', countryName: 'FR', organizationName: 'Org' };

    const fileExistsSpy = jest.spyOn(fileUtils, 'fileExistsAsync').mockResolvedValue(false);
    const ensureDirSpy = jest.spyOn(fileUtils, 'ensureDirAsync').mockResolvedValue(true);

    const result = await resolveOutputPaths(options, config, subject, 'web-standard');

    expect(result.outDir).toBe(path.win32.resolve('C:\\Users\\test'));
    expect(result.keyPath).toBe(path.win32.join(result.outDir, 'mycert.key'));
    expect(result.csrPath).toBe(path.win32.join(result.outDir, 'mycert.csr'));
    expect(ensureDirSpy).toHaveBeenCalledWith(result.outDir);

    fileExistsSpy.mockRestore();
    ensureDirSpy.mockRestore();
  });

  test('resolveFilename uses format variables and timestamp', () => {
    const config = baseConfig();
    config.storage.filename.format = '{{COMMON_NAME}}-{{TIMESTAMP}}-{{PRESET}}';
    config.storage.filename.timestampFormat = 'ignored';

    const subject = { commonName: 'My Site', countryName: 'FR', organizationName: 'Org' };
    const result = resolveFilename(config.storage, subject, 'web-standard');

    expect(result).toBe('my-site-20240101_120000-web-standard');
  });

  test('resolveFilename returns override basename when provided', () => {
    const config = baseConfig();
    const subject = { commonName: 'example.com', countryName: 'FR', organizationName: 'Org' };

    const result = resolveFilename(config.storage, subject, 'web-standard', 'override');

    expect(result).toBe('override');
  });
});
