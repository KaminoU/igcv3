import chalk from 'chalk';
import { AlignedRow, alignRows, bufferToPem, Status } from './formatting';

// ─────────────────────────────────────────────────────────────────────────────
// bufferToPem
// ─────────────────────────────────────────────────────────────────────────────

describe('bufferToPem', () => {
  it('converts DER buffer to PEM with correct headers (CERTIFICATE)', () => {
    // Simple test data (not a real cert, just testing encoding)
    const testData = Buffer.from('Hello, World!');
    const pem = bufferToPem(testData);

    expect(pem).toContain('-----BEGIN CERTIFICATE-----');
    expect(pem).toContain('-----END CERTIFICATE-----');
    expect(pem).toContain(testData.toString('base64'));
  });

  it('uses custom type header', () => {
    const testData = Buffer.from('test');
    const pem = bufferToPem(testData, 'PRIVATE KEY');

    expect(pem).toContain('-----BEGIN PRIVATE KEY-----');
    expect(pem).toContain('-----END PRIVATE KEY-----');
  });

  it('wraps base64 at 64 characters per line', () => {
    // Create a buffer that will produce a long base64 string
    const longData = Buffer.alloc(100, 'A');
    const pem = bufferToPem(longData);

    const lines = pem.split('\n');
    // Skip header and footer lines
    const base64Lines = lines.slice(1, -1);

    base64Lines.forEach((line) => {
      expect(line.length).toBeLessThanOrEqual(64);
    });
  });

  it('handles empty buffer', () => {
    const emptyBuffer = Buffer.alloc(0);
    const pem = bufferToPem(emptyBuffer);

    expect(pem).toBe('-----BEGIN CERTIFICATE-----\n\n-----END CERTIFICATE-----');
  });

  it('handles CSR type', () => {
    const testData = Buffer.from('csr-data');
    const pem = bufferToPem(testData, 'CERTIFICATE REQUEST');

    expect(pem).toContain('-----BEGIN CERTIFICATE REQUEST-----');
    expect(pem).toContain('-----END CERTIFICATE REQUEST-----');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// alignRows
// ─────────────────────────────────────────────────────────────────────────────

describe('alignRows', () => {
  it('aligns rows with padding based on longest label', () => {
    const rows: AlignedRow[] = [
      { label: 'Name', value: 'John' },
      { label: 'Organization', value: 'Acme Corp' },
    ];

    const result = alignRows(rows);

    // 'Organization' is 12 chars, 'Name' is 4 chars
    // So 'Name' should have 8 spaces of padding before it
    expect(result).toContain('        '); // 8 spaces before Name
    expect(result).toContain('Name');
    expect(result).toContain('Organization');
    expect(result).toContain('John');
    expect(result).toContain('Acme Corp');
  });

  it('handles empty array', () => {
    const result = alignRows([]);
    expect(result).toBe('');
  });

  it('handles single row', () => {
    const rows: AlignedRow[] = [{ label: 'Test', value: 'Value' }];
    const result = alignRows(rows);

    expect(result).toContain('Test');
    expect(result).toContain('Value');
    expect(result).toContain(' : '); // separator
  });

  it('uses formattedLabel when provided', () => {
    const rows: AlignedRow[] = [{ label: 'Raw', value: 'test', formattedLabel: 'FORMATTED' }];

    const result = alignRows(rows);

    // formattedLabel should be used instead of applying chalk to label
    expect(result).toContain('FORMATTED');
  });

  it('handles special characters in values', () => {
    const rows: AlignedRow[] = [
      { label: 'URL', value: 'https://example.com/path?query=1&foo=bar' },
    ];

    const result = alignRows(rows);
    expect(result).toContain('https://example.com/path?query=1&foo=bar');
  });

  it('preserves row order', () => {
    const rows: AlignedRow[] = [
      { label: 'First', value: '1' },
      { label: 'Second', value: '2' },
      { label: 'Third', value: '3' },
    ];

    const result = alignRows(rows);
    const lines = result.split('\n');

    expect(lines[0]).toContain('First');
    expect(lines[1]).toContain('Second');
    expect(lines[2]).toContain('Third');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Status
// ─────────────────────────────────────────────────────────────────────────────

describe('Status', () => {
  describe('success', () => {
    it('returns green text with checkmark emoji', () => {
      const result = Status.success('Operation completed');
      expect(result).toContain('✅');
      expect(result).toContain('Operation completed');
      // Verify chalk.green is applied
      expect(result).toBe(chalk.green('✅ Operation completed'));
    });

    it('handles empty message', () => {
      const result = Status.success('');
      expect(result).toBe(chalk.green('✅ '));
    });
  });

  describe('error', () => {
    it('returns red text with cross emoji', () => {
      const result = Status.error('Operation failed');
      expect(result).toContain('❌');
      expect(result).toContain('Operation failed');
      expect(result).toBe(chalk.red('❌ Operation failed'));
    });

    it('handles special characters', () => {
      const result = Status.error('Failed: /path/to/file.txt');
      expect(result).toContain('/path/to/file.txt');
    });
  });

  describe('warn', () => {
    it('returns yellow text with warning emoji', () => {
      const result = Status.warn('Something might be wrong');
      expect(result).toContain('⚠️');
      expect(result).toContain('Something might be wrong');
      expect(result).toBe(chalk.yellow('⚠️ Something might be wrong'));
    });
  });

  describe('info', () => {
    it('returns blue text with info emoji', () => {
      const result = Status.info('Additional information');
      expect(result).toContain('ℹ️');
      expect(result).toContain('Additional information');
      expect(result).toBe(chalk.blue('ℹ️ Additional information'));
    });
  });

  describe('consistency', () => {
    it('all methods return strings', () => {
      expect(typeof Status.success('test')).toBe('string');
      expect(typeof Status.error('test')).toBe('string');
      expect(typeof Status.warn('test')).toBe('string');
      expect(typeof Status.info('test')).toBe('string');
    });

    it('all methods preserve message content', () => {
      const message = 'Test message with numbers 123 and symbols !@#';
      expect(Status.success(message)).toContain(message);
      expect(Status.error(message)).toContain(message);
      expect(Status.warn(message)).toContain(message);
      expect(Status.info(message)).toContain(message);
    });
  });
});
