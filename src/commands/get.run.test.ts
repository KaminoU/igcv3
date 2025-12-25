import fs from 'fs';
import os from 'os';
import path from 'path';
import tls from 'tls';
import type { ConfigService } from '../config/service';
import { DEFAULT_CONFIG } from '../config/defaults';
import type { AppConfig } from '../config/schema';
import { runGet } from './get';
import { writeBinaryFile, writeTextFile } from '../utils/file';

jest.mock('../utils/file', () => {
  const actual = jest.requireActual('../utils/file');
  return {
    ...actual,
    writeTextFile: jest.fn(),
    writeBinaryFile: jest.fn(),
  };
});

const TEST_DIR = path.join(os.tmpdir(), 'igcv3-tests', 'unit-get');

const buildConfig = (): AppConfig => ({
  ...DEFAULT_CONFIG,
  storage: {
    ...DEFAULT_CONFIG.storage,
    paths: {
      ...DEFAULT_CONFIG.storage.paths,
      output: TEST_DIR,
      allowedOutputDirs: [TEST_DIR],
    },
  },
});

describe('runGet (unit)', () => {
  let tlsConnectSpy: jest.SpyInstance;

  beforeAll(() => {
    if (!fs.existsSync(TEST_DIR)) {
      fs.mkdirSync(TEST_DIR, { recursive: true });
    }
  });

  afterAll(() => {
    if (fs.existsSync(TEST_DIR)) {
      try {
        fs.rmSync(TEST_DIR, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup (e.g., locked files on Windows)
      }
    }
  });

  beforeEach(() => {
    (writeTextFile as jest.Mock).mockClear();
    (writeBinaryFile as jest.Mock).mockClear();

    const connectMock = (options: tls.ConnectionOptions, callback?: () => void): tls.TLSSocket => {
      let isDestroyed = false;
      void options;
      const socket = {
        getPeerCertificate: () => ({
          subject: { CN: 'Example' },
          issuer: { CN: 'Example CA' },
          valid_from: '2024-01-01',
          valid_to: '2026-01-01',
          raw: Buffer.from('abcd', 'utf8'),
          infoAccess: {},
        }),
        on: () => socket,
        setTimeout: () => undefined,
        destroy: () => {
          isDestroyed = true;
        },
      } as unknown as tls.TLSSocket;

      void isDestroyed;

      if (callback) {
        process.nextTick(callback);
      }
      return socket;
    };

    tlsConnectSpy = jest
      .spyOn(tls, 'connect')
      .mockImplementation(connectMock as unknown as typeof tls.connect);
  });

  afterEach(() => {
    tlsConnectSpy.mockRestore();
  });

  test('saves PEM by default when --out not provided', async () => {
    const config = buildConfig();
    const deps = { configService: { getConfig: () => config } as ConfigService };

    await runGet('example.com', {}, deps);

    expect(writeTextFile).toHaveBeenCalledTimes(1);
    const [filePath] = (writeTextFile as jest.Mock).mock.calls[0];
    expect(filePath).toContain('example.com.pem');
  });

  test('saves DER when --out is .der', async () => {
    const config = buildConfig();
    const deps = { configService: { getConfig: () => config } as ConfigService };

    await runGet('example.com', { out: path.join(TEST_DIR, 'cert.der') }, deps);

    expect(writeBinaryFile).toHaveBeenCalledTimes(1);
    const [filePath] = (writeBinaryFile as jest.Mock).mock.calls[0];
    expect(filePath).toContain('cert.der');
  });
});
