/**
 * Unit tests for output-path.ts
 * Tests output path resolution logic for CLI --out option.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { resolveOutputPath } from './output-path';

// ─────────────────────────────────────────────────────────────────────────────
// Test setup
// ─────────────────────────────────────────────────────────────────────────────

const TEST_DIR = path.join(os.tmpdir(), 'igcv3-tests', 'output-path-test');
const EXISTING_DIR = path.join(TEST_DIR, 'existing-dir');

const ALLOWED_DIRS = ['/tmp', 'C:\\', '.', TEST_DIR];
type ResolveOptions = Omit<Parameters<typeof resolveOutputPath>[0], 'allowedDirs'>;
const resolve = async (options: ResolveOptions) =>
  resolveOutputPath({ allowedDirs: ALLOWED_DIRS, ...options });

beforeAll(() => {
  // Create test directories
  if (!fs.existsSync(TEST_DIR)) {
    fs.mkdirSync(TEST_DIR, { recursive: true });
  }
  if (!fs.existsSync(EXISTING_DIR)) {
    fs.mkdirSync(EXISTING_DIR, { recursive: true });
  }
});

afterAll(() => {
  // Clean up test directories
  if (fs.existsSync(TEST_DIR)) {
    try {
      fs.rmSync(TEST_DIR, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup (e.g., locked files on Windows)
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// resolveOutputPath tests
// ─────────────────────────────────────────────────────────────────────────────

describe('resolveOutputPath', () => {
  describe('no --out provided (use defaults)', () => {
    it('should use defaultDir and defaultFilename', async () => {
      const result = await resolve({
        defaultDir: '/tmp/certs',
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      expect(result.directory).toBe('/tmp/certs');
      expect(result.filename).toBe('cert.pem');
      expect(result.filePath).toBe(path.join('/tmp/certs', 'cert.pem'));
      expect(result.dirCreated).toBe(false);
    });

    it('should default to current directory if defaultDir not provided', async () => {
      const result = await resolve({
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      expect(result.directory).toBe('.');
      expect(result.filename).toBe('cert.pem');
      expect(result.filePath).toBe(path.join('.', 'cert.pem'));
    });

    it('should apply extension if provided', async () => {
      const result = await resolve({
        defaultFilename: 'cert',
        extension: '.pem',
        createDir: false,
      });

      expect(result.filename).toBe('cert.pem');
    });

    it('should not duplicate extension if already present', async () => {
      const result = await resolve({
        defaultFilename: 'cert.pem',
        extension: '.pem',
        createDir: false,
      });

      expect(result.filename).toBe('cert.pem');
    });

    it('should handle extension without leading dot', async () => {
      const result = await resolve({
        defaultFilename: 'cert',
        extension: 'pem',
        createDir: false,
      });

      expect(result.filename).toBe('cert.pem');
    });
  });

  describe('--out is a directory path', () => {
    it('should detect directory with trailing slash', async () => {
      const result = await resolve({
        out: '/tmp/certs/',
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      expect(result.directory).toBe('/tmp/certs');
      expect(result.filename).toBe('cert.pem');
      expect(result.filePath).toBe(path.join('/tmp/certs', 'cert.pem'));
    });

    it('should detect directory with trailing backslash (Windows)', async () => {
      const result = await resolve({
        out: 'C:\\certs\\',
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      expect(result.directory).toBe('C:\\certs');
      expect(result.filename).toBe('cert.pem');
    });

    it('should detect existing directory', async () => {
      const result = await resolve({
        out: EXISTING_DIR,
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      expect(result.directory).toBe(EXISTING_DIR);
      expect(result.filename).toBe('cert.pem');
    });

    it('should treat path without extension as directory', async () => {
      const result = await resolve({
        out: '/tmp/newdir',
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      expect(result.directory).toBe('/tmp/newdir');
      expect(result.filename).toBe('cert.pem');
    });
  });

  describe('--out is a file path', () => {
    it('should use the file path as-is', async () => {
      const testPath = '/tmp/certs/my-cert.pem';
      const result = await resolve({
        out: testPath,
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      expect(result.directory).toBe(path.dirname(testPath));
      expect(result.filename).toBe('my-cert.pem');
      expect(result.filePath).toBe(path.join(path.dirname(testPath), 'my-cert.pem'));
    });

    it('should add extension if missing from filename', async () => {
      // When out has an extension but not the target extension
      const result = await resolve({
        out: '/tmp/certs/my-cert.csr',
        defaultFilename: 'cert.pem',
        extension: '.pem',
        createDir: false,
      });

      // Extension enforcement adds .pem to .csr
      expect(result.filename).toBe('my-cert.csr.pem');
    });

    it('should not duplicate extension', async () => {
      const result = await resolve({
        out: '/tmp/certs/my-cert.pem',
        defaultFilename: 'cert.pem',
        extension: '.pem',
        createDir: false,
      });

      expect(result.filename).toBe('my-cert.pem');
    });

    it('should handle file path with different extension', async () => {
      const result = await resolve({
        out: '/tmp/certs/my-cert.csr',
        defaultFilename: 'cert.pem',
        extension: '.pem',
        createDir: false,
      });

      // Extension enforcement: .csr → .csr.pem
      expect(result.filename).toBe('my-cert.csr.pem');
    });

    it('should handle nested directory in file path', async () => {
      const result = await resolve({
        out: '/tmp/certs/2024/my-cert.pem',
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      expect(result.directory).toBe('/tmp/certs/2024');
      expect(result.filename).toBe('my-cert.pem');
    });
  });

  describe('directory creation', () => {
    it('should create directory when createDir=true and dir does not exist', async () => {
      const newDir = path.join(TEST_DIR, 'auto-created');

      // Ensure it doesn't exist before test
      if (fs.existsSync(newDir)) {
        try {
          fs.rmSync(newDir, { recursive: true, force: true });
        } catch {
          // Best-effort cleanup (e.g., locked files on Windows)
        }
      }

      const result = await resolve({
        out: newDir,
        defaultFilename: 'cert.pem',
        createDir: true,
      });

      expect(result.dirCreated).toBe(true);
      expect(fs.existsSync(newDir)).toBe(true);

      // Cleanup
      try {
        fs.rmSync(newDir, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup (e.g., locked files on Windows)
      }
    });

    it('should not create directory when createDir=false', async () => {
      const newDir = path.join(TEST_DIR, 'not-created');

      // Ensure it doesn't exist
      if (fs.existsSync(newDir)) {
        try {
          fs.rmSync(newDir, { recursive: true, force: true });
        } catch {
          // Best-effort cleanup (e.g., locked files on Windows)
        }
      }

      const result = await resolve({
        out: newDir,
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      expect(result.dirCreated).toBe(false);
      expect(fs.existsSync(newDir)).toBe(false);
    });

    it('should not set dirCreated when directory already exists', async () => {
      const result = await resolve({
        out: EXISTING_DIR,
        defaultFilename: 'cert.pem',
        createDir: true,
      });

      expect(result.dirCreated).toBe(false);
    });

    it('should create nested directories', async () => {
      const nestedDir = path.join(TEST_DIR, 'level1', 'level2', 'level3');

      // Ensure it doesn't exist
      if (fs.existsSync(path.join(TEST_DIR, 'level1'))) {
        try {
          fs.rmSync(path.join(TEST_DIR, 'level1'), { recursive: true, force: true });
        } catch {
          // Best-effort cleanup (e.g., locked files on Windows)
        }
      }

      const result = await resolve({
        out: nestedDir,
        defaultFilename: 'cert.pem',
        createDir: true,
      });

      expect(result.dirCreated).toBe(true);
      expect(fs.existsSync(nestedDir)).toBe(true);

      // Cleanup
      try {
        fs.rmSync(path.join(TEST_DIR, 'level1'), { recursive: true, force: true });
      } catch {
        // Best-effort cleanup (e.g., locked files on Windows)
      }
    });
  });

  describe('extension handling', () => {
    it('should be case-insensitive for extension matching', async () => {
      const result = await resolve({
        out: '/tmp/cert.PEM',
        defaultFilename: 'cert.pem',
        extension: '.pem',
        createDir: false,
      });

      expect(result.filename).toBe('cert.PEM');
    });

    it('should handle extension with leading dot', async () => {
      const result = await resolve({
        defaultFilename: 'cert',
        extension: '.pem',
        createDir: false,
      });

      expect(result.filename).toBe('cert.pem');
    });

    it('should handle extension without leading dot', async () => {
      const result = await resolve({
        defaultFilename: 'cert',
        extension: 'pem',
        createDir: false,
      });

      expect(result.filename).toBe('cert.pem');
    });

    it('should not add extension when not specified', async () => {
      const result = await resolve({
        out: '/tmp/cert',
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      // No extension enforcement → keeps "cert" as filename
      expect(result.filename).toBe('cert.pem');
    });
  });

  describe('edge cases', () => {
    it('should handle relative paths', async () => {
      const result = await resolve({
        out: './output/cert.pem',
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      expect(result.directory).toBe('./output');
      expect(result.filename).toBe('cert.pem');
    });

    type PathSpy = ReturnType<typeof jest.spyOn>;

    let dirnameSpy: PathSpy | undefined;
    let basenameSpy: PathSpy | undefined;
    let joinSpy: PathSpy | undefined;

    it('should handle absolute Windows paths', async () => {
      if (process.platform !== 'win32') {
        dirnameSpy = jest.spyOn(path, 'dirname').mockImplementation(path.win32.dirname);
        basenameSpy = jest.spyOn(path, 'basename').mockImplementation(path.win32.basename);
        joinSpy = jest.spyOn(path, 'join').mockImplementation(path.win32.join);
      }

      const result = await resolve({
        out: 'C:\\Users\\test\\cert.pem',
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      if (dirnameSpy && basenameSpy && joinSpy) {
        dirnameSpy.mockRestore();
        basenameSpy.mockRestore();
        joinSpy.mockRestore();

        dirnameSpy = undefined;
        basenameSpy = undefined;
        joinSpy = undefined;
      }

      expect(result.directory).toBe('C:\\Users\\test');
      expect(result.filename).toBe('cert.pem');
    });

    it('should handle paths with special characters', async () => {
      const result = await resolve({
        out: '/tmp/certs (2024)/my-cert.pem',
        defaultFilename: 'cert.pem',
        createDir: false,
      });

      expect(result.directory).toBe('/tmp/certs (2024)');
      expect(result.filename).toBe('my-cert.pem');
    });

    it('should handle empty defaultFilename with extension', async () => {
      const result = await resolve({
        defaultFilename: '',
        extension: '.pem',
        createDir: false,
      });

      expect(result.filename).toBe('.pem');
    });
  });
});
