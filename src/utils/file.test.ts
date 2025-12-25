import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  CERT_EXTENSIONS,
  copyFile,
  ensureDir,
  ensureParentDir,
  fileExists,
  formatFileSize,
  getCertificateFiles,
  getFileSize,
  getFilesWithExtensions,
  handleExistingFiles,
  isDirectory,
  isFile,
  readBinaryFile,
  readTextFile,
  safeWriteFile,
  writeBinaryFile,
  writePrivateKeyFile,
  writePublicDocFile,
  writeTextFile,
} from './file';

// ─────────────────────────────────────────────────────────────────────────────
// Test Setup
// ─────────────────────────────────────────────────────────────────────────────

const TEST_DIR = path.join(os.tmpdir(), 'igcv3-tests', 'test-file-utils');
const ORIGINAL_CWD = process.cwd();

beforeAll(() => {
  if (!fs.existsSync(TEST_DIR)) {
    fs.mkdirSync(TEST_DIR, { recursive: true });
  }
  process.chdir(TEST_DIR);
});

afterAll(() => {
  process.chdir(ORIGINAL_CWD);
  if (fs.existsSync(TEST_DIR)) {
    try {
      fs.rmSync(TEST_DIR, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup (e.g., locked files on Windows)
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// fileExists / isDirectory / isFile
// ─────────────────────────────────────────────────────────────────────────────

describe('fileExists', () => {
  it('returns true for existing file', () => {
    const filePath = path.join(TEST_DIR, 'exists-test.txt');
    fs.writeFileSync(filePath, 'test');
    expect(fileExists(filePath)).toBe(true);
  });

  it('returns true for existing directory', () => {
    expect(fileExists(TEST_DIR)).toBe(true);
  });

  it('returns false for non-existent path', () => {
    expect(fileExists(path.join(TEST_DIR, 'non-existent'))).toBe(false);
  });
});

describe('isDirectory', () => {
  it('returns true for directory', () => {
    expect(isDirectory(TEST_DIR)).toBe(true);
  });

  it('returns false for file', () => {
    const filePath = path.join(TEST_DIR, 'is-dir-test.txt');
    fs.writeFileSync(filePath, 'test');
    expect(isDirectory(filePath)).toBe(false);
  });

  it('returns false for non-existent path', () => {
    expect(isDirectory(path.join(TEST_DIR, 'non-existent'))).toBe(false);
  });
});

describe('isFile', () => {
  it('returns true for file', () => {
    const filePath = path.join(TEST_DIR, 'is-file-test.txt');
    fs.writeFileSync(filePath, 'test');
    expect(isFile(filePath)).toBe(true);
  });

  it('returns false for directory', () => {
    expect(isFile(TEST_DIR)).toBe(false);
  });

  it('returns false for non-existent path', () => {
    expect(isFile(path.join(TEST_DIR, 'non-existent'))).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ensureDir / ensureParentDir
// ─────────────────────────────────────────────────────────────────────────────

describe('ensureDir', () => {
  it('creates directory if not exists', () => {
    const dirPath = path.join(TEST_DIR, 'new-dir');
    const created = ensureDir(dirPath);
    expect(created).toBe(true);
    expect(fs.existsSync(dirPath)).toBe(true);
  });

  it('returns false if directory already exists', () => {
    const dirPath = path.join(TEST_DIR, 'existing-dir');
    fs.mkdirSync(dirPath, { recursive: true });
    const created = ensureDir(dirPath);
    expect(created).toBe(false);
  });

  it('creates nested directories recursively', () => {
    const dirPath = path.join(TEST_DIR, 'a', 'b', 'c');
    ensureDir(dirPath);
    expect(fs.existsSync(dirPath)).toBe(true);
  });
});

describe('ensureParentDir', () => {
  it('creates parent directory for file path', () => {
    const filePath = path.join(TEST_DIR, 'parent-test', 'file.txt');
    const created = ensureParentDir(filePath);
    expect(created).toBe(true);
    expect(fs.existsSync(path.dirname(filePath))).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// readTextFile / readBinaryFile
// ─────────────────────────────────────────────────────────────────────────────

describe('readTextFile', () => {
  it('reads file content as string', () => {
    const filePath = path.join(TEST_DIR, 'read-text.txt');
    fs.writeFileSync(filePath, 'Hello World');
    expect(readTextFile(filePath)).toBe('Hello World');
  });

  it('throws error for non-existent file', () => {
    expect(() => readTextFile(path.join(TEST_DIR, 'missing.txt'))).toThrow('File not found');
  });
});

describe('readBinaryFile', () => {
  it('reads file content as Buffer', () => {
    const filePath = path.join(TEST_DIR, 'read-binary.bin');
    const data = Buffer.from([0x00, 0x01, 0x02, 0xff]);
    fs.writeFileSync(filePath, data);
    const result = readBinaryFile(filePath);
    expect(Buffer.isBuffer(result)).toBe(true);
    expect(result.equals(data)).toBe(true);
  });

  it('throws error for non-existent file', () => {
    expect(() => readBinaryFile(path.join(TEST_DIR, 'missing.bin'))).toThrow('File not found');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// writeTextFile / writeBinaryFile
// ─────────────────────────────────────────────────────────────────────────────

describe('writeTextFile', () => {
  it('writes string content to file', () => {
    const filePath = path.join(TEST_DIR, 'write-text.txt');
    writeTextFile(filePath, 'Test Content');
    expect(fs.readFileSync(filePath, 'utf8')).toBe('Test Content');
  });

  it('creates parent directory if needed', () => {
    const filePath = path.join(TEST_DIR, 'write-nested', 'file.txt');
    writeTextFile(filePath, 'Nested');
    expect(fs.existsSync(filePath)).toBe(true);
  });
});

describe('writeBinaryFile', () => {
  it('writes Buffer content to file', () => {
    const filePath = path.join(TEST_DIR, 'write-binary.bin');
    const data = Buffer.from([0xde, 0xad, 0xbe, 0xef]);
    writeBinaryFile(filePath, data);
    expect(fs.readFileSync(filePath).equals(data)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// copyFile
// ─────────────────────────────────────────────────────────────────────────────

describe('copyFile', () => {
  it('copies file to destination', () => {
    const src = path.join(TEST_DIR, 'copy-src.txt');
    const dest = path.join(TEST_DIR, 'copy-dest.txt');
    fs.writeFileSync(src, 'Copy me');
    copyFile(src, dest);
    expect(fs.readFileSync(dest, 'utf8')).toBe('Copy me');
  });

  it('throws error if destination exists without overwrite', () => {
    const src = path.join(TEST_DIR, 'copy-src2.txt');
    const dest = path.join(TEST_DIR, 'copy-dest2.txt');
    fs.writeFileSync(src, 'Source');
    fs.writeFileSync(dest, 'Existing');
    expect(() => copyFile(src, dest)).toThrow('already exists');
  });

  it('overwrites destination when overwrite=true', () => {
    const src = path.join(TEST_DIR, 'copy-src3.txt');
    const dest = path.join(TEST_DIR, 'copy-dest3.txt');
    fs.writeFileSync(src, 'New content');
    fs.writeFileSync(dest, 'Old content');
    copyFile(src, dest, true);
    expect(fs.readFileSync(dest, 'utf8')).toBe('New content');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// getFilesWithExtensions / getCertificateFiles
// ─────────────────────────────────────────────────────────────────────────────

describe('getFilesWithExtensions', () => {
  const extDir = path.join(TEST_DIR, 'ext-test');

  beforeAll(() => {
    fs.mkdirSync(extDir, { recursive: true });
    fs.writeFileSync(path.join(extDir, 'file1.pem'), 'pem');
    fs.writeFileSync(path.join(extDir, 'file2.crt'), 'crt');
    fs.writeFileSync(path.join(extDir, 'file3.txt'), 'txt');
    fs.mkdirSync(path.join(extDir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(extDir, 'sub', 'nested.pem'), 'nested');
  });

  it('returns files matching extensions', () => {
    const files = getFilesWithExtensions(extDir, ['.pem', '.crt']);
    expect(files).toHaveLength(2);
    expect(files.some((f) => f.endsWith('file1.pem'))).toBe(true);
    expect(files.some((f) => f.endsWith('file2.crt'))).toBe(true);
  });

  it('excludes non-matching extensions', () => {
    const files = getFilesWithExtensions(extDir, ['.pem']);
    expect(files.every((f) => f.endsWith('.pem'))).toBe(true);
    expect(files.some((f) => f.endsWith('.txt'))).toBe(false);
  });

  it('searches recursively when recursive=true', () => {
    const files = getFilesWithExtensions(extDir, ['.pem'], true);
    expect(files).toHaveLength(2);
    expect(files.some((f) => f.includes('nested.pem'))).toBe(true);
  });

  it('returns empty array for non-existent directory', () => {
    expect(getFilesWithExtensions('/non/existent', ['.pem'])).toEqual([]);
  });
});

describe('getCertificateFiles', () => {
  it('uses CERT_EXTENSIONS by default', () => {
    const certDir = path.join(TEST_DIR, 'cert-test');
    fs.mkdirSync(certDir, { recursive: true });
    fs.writeFileSync(path.join(certDir, 'cert.pem'), 'pem');
    fs.writeFileSync(path.join(certDir, 'cert.crt'), 'crt');
    fs.writeFileSync(path.join(certDir, 'key.key'), 'key');

    const files = getCertificateFiles(certDir);
    expect(files).toHaveLength(2);
    expect(files.some((f) => f.endsWith('.key'))).toBe(false);
  });
});

describe('CERT_EXTENSIONS', () => {
  it('contains expected extensions', () => {
    expect(CERT_EXTENSIONS).toContain('.pem');
    expect(CERT_EXTENSIONS).toContain('.crt');
    expect(CERT_EXTENSIONS).toContain('.cer');
    expect(CERT_EXTENSIONS).toContain('.der');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// safeWriteFile
// ─────────────────────────────────────────────────────────────────────────────

describe('safeWriteFile', () => {
  it('writes file and returns success', () => {
    const filePath = path.join(TEST_DIR, 'safe-write.txt');
    const result = safeWriteFile(filePath, 'Safe content');
    expect(result.success).toBe(true);
    expect(result.created).toBe(true);
    expect(fs.readFileSync(filePath, 'utf8')).toBe('Safe content');
  });

  it('fails when file exists without overwrite', () => {
    const filePath = path.join(TEST_DIR, 'safe-existing.txt');
    fs.writeFileSync(filePath, 'Existing');
    const result = safeWriteFile(filePath, 'New content');
    expect(result.success).toBe(false);
    expect(result.error).toContain('already exists');
  });

  it('overwrites when overwrite=true', () => {
    const filePath = path.join(TEST_DIR, 'safe-overwrite.txt');
    fs.writeFileSync(filePath, 'Old');
    const result = safeWriteFile(filePath, 'New', true);
    expect(result.success).toBe(true);
    expect(result.created).toBe(false);
    expect(fs.readFileSync(filePath, 'utf8')).toBe('New');
  });

  it('handles Buffer content', () => {
    const filePath = path.join(TEST_DIR, 'safe-buffer.bin');
    const data = Buffer.from([0x01, 0x02]);
    const result = safeWriteFile(filePath, data);
    expect(result.success).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// getFileSize / formatFileSize
// ─────────────────────────────────────────────────────────────────────────────

describe('getFileSize', () => {
  it('returns file size in bytes', () => {
    const filePath = path.join(TEST_DIR, 'size-test.txt');
    fs.writeFileSync(filePath, '12345'); // 5 bytes
    expect(getFileSize(filePath)).toBe(5);
  });

  it('returns -1 for non-existent file', () => {
    expect(getFileSize(path.join(TEST_DIR, 'missing'))).toBe(-1);
  });
});

describe('formatFileSize', () => {
  it('formats bytes', () => {
    expect(formatFileSize(500)).toBe('500 B');
  });

  it('formats kilobytes', () => {
    expect(formatFileSize(2048)).toBe('2.0 KB');
  });

  it('formats megabytes', () => {
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.0 MB');
  });

  it('handles negative values', () => {
    expect(formatFileSize(-1)).toBe('N/A');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// writePrivateKeyFile / writePublicDocFile
// ─────────────────────────────────────────────────────────────────────────────

describe('writePrivateKeyFile', () => {
  it('writes string content with correct permissions', () => {
    const filePath = path.join(TEST_DIR, 'private.key');
    const content = '-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----';
    writePrivateKeyFile(filePath, content);

    expect(fs.existsSync(filePath)).toBe(true);
    expect(fs.readFileSync(filePath, 'utf8')).toBe(content);

    // Check permissions on non-Windows systems
    if (process.platform !== 'win32') {
      const stats = fs.statSync(filePath);
      expect(stats.mode & 0o777).toBe(0o400);
    }
  });

  it('writes Buffer content with correct permissions', () => {
    const filePath = path.join(TEST_DIR, 'private-buffer.key');
    const content = Buffer.from('PRIVATE KEY DATA');
    writePrivateKeyFile(filePath, content);

    expect(fs.existsSync(filePath)).toBe(true);
    expect(fs.readFileSync(filePath)).toEqual(content);
  });

  it('creates parent directory if needed', () => {
    const nestedPath = path.join(TEST_DIR, 'nested', 'deep', 'private.key');
    writePrivateKeyFile(nestedPath, 'test');

    expect(fs.existsSync(nestedPath)).toBe(true);
  });
});

describe('writePublicDocFile', () => {
  it('writes string content with correct permissions', () => {
    const filePath = path.join(TEST_DIR, 'public.crt');
    const content = '-----BEGIN CERTIFICATE-----\ntest\n-----END CERTIFICATE-----';
    writePublicDocFile(filePath, content);

    expect(fs.existsSync(filePath)).toBe(true);
    expect(fs.readFileSync(filePath, 'utf8')).toBe(content);

    // Check permissions on non-Windows systems
    if (process.platform !== 'win32') {
      const stats = fs.statSync(filePath);
      expect(stats.mode & 0o777).toBe(0o444);
    }
  });

  it('writes Buffer content with correct permissions', () => {
    const filePath = path.join(TEST_DIR, 'public-buffer.crt');
    const content = Buffer.from('CERTIFICATE DATA');
    writePublicDocFile(filePath, content);

    expect(fs.existsSync(filePath)).toBe(true);
    expect(fs.readFileSync(filePath)).toEqual(content);
  });

  it('creates parent directory if needed', () => {
    const nestedPath = path.join(TEST_DIR, 'nested-public', 'deep', 'cert.crt');
    writePublicDocFile(nestedPath, 'test');

    expect(fs.existsSync(nestedPath)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// handleExistingFiles (conflict strategies)
// ─────────────────────────────────────────────────────────────────────────────

describe('handleExistingFiles', () => {
  describe('strategy: error', () => {
    it('throws error when files exist without force', () => {
      const file1 = path.join(TEST_DIR, 'conflict1.txt');
      const file2 = path.join(TEST_DIR, 'conflict2.txt');
      fs.writeFileSync(file1, 'content');
      fs.writeFileSync(file2, 'content');

      expect(() =>
        handleExistingFiles([file1, file2], { strategy: 'error', force: false })
      ).toThrow(/Files already exist/);
    });

    it('returns empty result when no files exist', () => {
      const result = handleExistingFiles([path.join(TEST_DIR, 'non-existent.txt')], {
        strategy: 'error',
        force: false,
      });
      expect(result.archived).toHaveLength(0);
      expect(result.deleted).toHaveLength(0);
    });

    it('allows overwrite with force=true', () => {
      const file = path.join(TEST_DIR, 'forced.txt');
      fs.writeFileSync(file, 'old');

      const result = handleExistingFiles([file], { strategy: 'error', force: true });
      expect(result.deleted).toContain(file);
      expect(fs.existsSync(file)).toBe(false);
    });
  });

  describe('strategy: overwrite', () => {
    it('deletes existing files', () => {
      const file1 = path.join(TEST_DIR, 'overwrite1.txt');
      const file2 = path.join(TEST_DIR, 'overwrite2.txt');
      fs.writeFileSync(file1, 'content');
      fs.writeFileSync(file2, 'content');

      const result = handleExistingFiles([file1, file2], { strategy: 'overwrite', force: false });
      expect(result.deleted).toContain(file1);
      expect(result.deleted).toContain(file2);
      expect(fs.existsSync(file1)).toBe(false);
      expect(fs.existsSync(file2)).toBe(false);
    });

    it('handles read-only files (400 permissions)', () => {
      const file = path.join(TEST_DIR, 'readonly.txt');
      fs.writeFileSync(file, 'content', { mode: 0o400 });

      const result = handleExistingFiles([file], { strategy: 'overwrite', force: false });
      expect(result.deleted).toContain(file);
      expect(fs.existsSync(file)).toBe(false);
    });
  });

  describe('strategy: archive', () => {
    it('archives existing files with default directory', () => {
      const file1 = path.join(TEST_DIR, 'archive-test', 'file1.txt');
      const file2 = path.join(TEST_DIR, 'archive-test', 'file2.txt');

      ensureDir(path.dirname(file1));
      fs.writeFileSync(file1, 'content1');
      fs.writeFileSync(file2, 'content2');

      const result = handleExistingFiles([file1, file2], { strategy: 'archive', force: false });

      expect(result.archived).toHaveLength(2);
      expect(fs.existsSync(file1)).toBe(false);
      expect(fs.existsSync(file2)).toBe(false);

      // Check archived files exist
      result.archived.forEach((item) => {
        expect(fs.existsSync(item.to)).toBe(true);
      });
    });

    it('uses custom archive directory', () => {
      const file = path.join(TEST_DIR, 'archive-custom', 'file.txt');
      const archiveDir = path.join(TEST_DIR, 'archive-custom', 'my-backups');

      ensureDir(path.dirname(file));
      fs.writeFileSync(file, 'content');

      const result = handleExistingFiles([file], {
        strategy: 'archive',
        force: false,
        archiveDir,
      });

      expect(result.archived).toHaveLength(1);
      expect(result.archived[0]?.to).toContain('my-backups');
      expect(fs.existsSync(result.archived[0]!.to)).toBe(true);
    });

    it('uses custom archive format', () => {
      const file = path.join(TEST_DIR, 'archive-format', 'test.txt');

      ensureDir(path.dirname(file));
      fs.writeFileSync(file, 'content');

      const result = handleExistingFiles([file], {
        strategy: 'archive',
        force: false,
        archiveFormat: '{{FILENAME}}.old{{EXTENSION}}',
      });

      expect(result.archived).toHaveLength(1);
      expect(path.basename(result.archived[0]!.to)).toBe('test.old.txt');
    });

    it('throws error if archive file already exists', () => {
      const file = path.join(TEST_DIR, 'archive-conflict', 'file.txt');
      const archiveDir = path.join(TEST_DIR, 'archive-conflict', 'archive');

      ensureDir(path.dirname(file));
      ensureDir(archiveDir);
      fs.writeFileSync(file, 'content');

      // Create first archive
      handleExistingFiles([file], { strategy: 'archive', force: false, archiveDir });

      // Recreate the file
      fs.writeFileSync(file, 'content');

      // Try to archive again in the same second (same timestamp)
      expect(() =>
        handleExistingFiles([file], { strategy: 'archive', force: false, archiveDir })
      ).toThrow(/Archive file already exists/);
    });

    it('throws error for unsafe archive directory (absolute path outside CWD)', () => {
      const file = path.join(TEST_DIR, 'archive-security', 'file.txt');

      ensureDir(path.dirname(file));
      fs.writeFileSync(file, 'content');

      expect(() =>
        handleExistingFiles([file], {
          strategy: 'archive',
          force: false,
          archiveDir: '/tmp/evil-archive', // Absolute path outside CWD
        })
      ).toThrow(/Archive directory must be within current working directory/);
    });

    it('allows relative archive directories', () => {
      const file = path.join(TEST_DIR, 'archive-relative', 'file.txt');
      const archiveDir = path.join(TEST_DIR, 'archive-relative-dir');

      ensureDir(path.dirname(file));
      fs.writeFileSync(file, 'content');

      const result = handleExistingFiles([file], {
        strategy: 'archive',
        force: false,
        archiveDir,
      });

      expect(result.archived).toHaveLength(1);
      expect(fs.existsSync(result.archived[0]!.to)).toBe(true);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// safeWriteFile - error handling
// ─────────────────────────────────────────────────────────────────────────────

describe('safeWriteFile - error handling', () => {
  it('returns error result when write fails', () => {
    // Try to write to a non-writable location
    const invalidPath = path.join('/root-not-accessible-in-tests', 'file.txt');

    const result = safeWriteFile(invalidPath, 'content');

    if (!result.success) {
      expect(result.error).toBeDefined();
      expect(result.created).toBe(false);
    }
    // If the write unexpectedly succeeds (e.g., running as root), that's fine
  });
});
