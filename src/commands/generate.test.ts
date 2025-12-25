import fs from 'fs';
import os from 'os';
import path from 'path';
import { ensureDir, fileExists, writeTextFile } from '../utils/file';
import { generateCommand } from './generate';

// Mock dependencies
jest.mock('../services/pki.service');
jest.mock('../utils/logger');
jest.mock('../utils/prompts');
jest.mock('ora', () => {
  return jest.fn().mockImplementation(() => ({
    start: jest.fn(),
    succeed: jest.fn(),
    fail: jest.fn(),
    text: '',
    isSpinning: false,
  }));
});

describe('Generate Command (Unit)', () => {
  const testDir = path.join(os.tmpdir(), 'igcv3-tests', 'test-gen-cmd');
  const keyPath = path.join(testDir, 'existing.key');

  beforeAll(() => {
    ensureDir(testDir);
    // Create a dummy key file
    writeTextFile(
      keyPath,
      '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA...\n-----END RSA PRIVATE KEY-----'
    );
  });

  afterAll(() => {
    if (fileExists(testDir)) {
      try {
        fs.rmSync(testDir, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup (e.g., locked files on Windows)
      }
    }
  });

  it('should have --key option', () => {
    const keyOption = generateCommand.options.find((o) => o.attributeName() === 'key');
    expect(keyOption).toBeDefined();
    expect(keyOption?.description).toContain('existing private key');
  });

  it('should have --vars option', () => {
    const varsOption = generateCommand.options.find((o) => o.attributeName() === 'vars');
    expect(varsOption).toBeDefined();
    expect(varsOption?.description).toContain('List of variables');
  });
});
