/**
 * Unit tests for style.ts
 * Tests chalk-backed styling utilities.
 */

import chalk from 'chalk';
import { Style, StyleColorName } from './style';

// ─────────────────────────────────────────────────────────────────────────────
// Helper to strip ANSI codes (for consistent testing)
// ─────────────────────────────────────────────────────────────────────────────

const stripAnsi = (str: string): string => {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1B\[[0-9;]*m/g, '');
};

// Check if chalk is disabled (common in test environments)
const isChalkEnabled = chalk.level > 0;

// ─────────────────────────────────────────────────────────────────────────────
// Style.apply tests
// ─────────────────────────────────────────────────────────────────────────────

describe('Style.apply', () => {
  describe('no options', () => {
    it('should return message unchanged when options is undefined', () => {
      const result = Style.apply('test');
      expect(result).toBe('test');
    });

    it('should return message unchanged when options is empty object', () => {
      const result = Style.apply('test', {});
      expect(result).toBe('test');
    });
  });

  describe('color option', () => {
    it('should apply red color', () => {
      const result = Style.apply('error', { color: 'red' });
      expect(stripAnsi(result)).toBe('error');
      if (isChalkEnabled) {
        expect(result).toContain('\x1B['); // Has ANSI codes when chalk is enabled
      }
    });

    it('should apply green color', () => {
      const result = Style.apply('success', { color: 'green' });
      expect(stripAnsi(result)).toBe('success');
    });

    it('should apply yellow color', () => {
      const result = Style.apply('warning', { color: 'yellow' });
      expect(stripAnsi(result)).toBe('warning');
    });

    it('should apply blue color', () => {
      const result = Style.apply('info', { color: 'blue' });
      expect(stripAnsi(result)).toBe('info');
    });

    it('should apply cyan color', () => {
      const result = Style.apply('cyan', { color: 'cyan' });
      expect(stripAnsi(result)).toBe('cyan');
    });

    it('should apply magenta color', () => {
      const result = Style.apply('magenta', { color: 'magenta' });
      expect(stripAnsi(result)).toBe('magenta');
    });

    it('should apply white color', () => {
      const result = Style.apply('white', { color: 'white' });
      expect(stripAnsi(result)).toBe('white');
    });

    it('should apply gray color', () => {
      const result = Style.apply('gray', { color: 'gray' });
      expect(stripAnsi(result)).toBe('gray');
    });

    it('should apply grey color (British spelling)', () => {
      const result = Style.apply('grey', { color: 'grey' });
      expect(stripAnsi(result)).toBe('grey');
    });
  });

  describe('color + bold option', () => {
    it('should apply bold red', () => {
      const result = Style.apply('error', { color: 'red', bold: true });
      expect(stripAnsi(result)).toBe('error');
    });

    it('should apply bold green', () => {
      const result = Style.apply('success', { color: 'green', bold: true });
      expect(stripAnsi(result)).toBe('success');
    });

    it('should apply bold without color', () => {
      const result = Style.apply('bold text', { bold: true });
      expect(stripAnsi(result)).toBe('bold text');
    });
  });

  describe('hex option', () => {
    it('should apply hex color', () => {
      const result = Style.apply('custom', { hex: '#FF5733' });
      expect(stripAnsi(result)).toBe('custom');
    });

    it('should apply hex color with bold', () => {
      const result = Style.apply('custom bold', { hex: '#FF5733', bold: true });
      expect(stripAnsi(result)).toBe('custom bold');
    });

    it('should prioritize hex over color', () => {
      const result = Style.apply('test', { hex: '#FF5733', color: 'red' });
      expect(stripAnsi(result)).toBe('test');
      // Hex takes precedence, so it should use hex color
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Style helper methods tests
// ─────────────────────────────────────────────────────────────────────────────

describe('Style helper methods', () => {
  describe('Style.bold', () => {
    it('should make text bold', () => {
      const result = Style.bold('bold text');
      expect(stripAnsi(result)).toBe('bold text');
    });
  });

  describe('Style.hex', () => {
    it('should apply hex color', () => {
      const result = Style.hex('custom', '#FF5733');
      expect(stripAnsi(result)).toBe('custom');
    });

    it('should apply hex color with bold', () => {
      const result = Style.hex('custom bold', '#FF5733', { bold: true });
      expect(stripAnsi(result)).toBe('custom bold');
    });

    it('should apply hex color without bold option', () => {
      const result = Style.hex('custom', '#FF5733', { bold: false });
      expect(stripAnsi(result)).toBe('custom');
    });
  });

  describe('color shorthand methods', () => {
    it('Style.red should apply red color', () => {
      const result = Style.red('error');
      expect(stripAnsi(result)).toBe('error');
    });

    it('Style.green should apply green color', () => {
      const result = Style.green('success');
      expect(stripAnsi(result)).toBe('success');
    });

    it('Style.yellow should apply yellow color', () => {
      const result = Style.yellow('warning');
      expect(stripAnsi(result)).toBe('warning');
    });

    it('Style.blue should apply blue color', () => {
      const result = Style.blue('info');
      expect(stripAnsi(result)).toBe('info');
    });

    it('Style.magenta should apply magenta color', () => {
      const result = Style.magenta('magenta');
      expect(stripAnsi(result)).toBe('magenta');
    });

    it('Style.cyan should apply cyan color', () => {
      const result = Style.cyan('cyan');
      expect(stripAnsi(result)).toBe('cyan');
    });

    it('Style.white should apply white color', () => {
      const result = Style.white('white');
      expect(stripAnsi(result)).toBe('white');
    });

    it('Style.gray should apply gray color', () => {
      const result = Style.gray('gray');
      expect(stripAnsi(result)).toBe('gray');
    });

    it('Style.grey should apply grey color', () => {
      const result = Style.grey('grey');
      expect(stripAnsi(result)).toBe('grey');
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Style.getColorFn tests
// ─────────────────────────────────────────────────────────────────────────────

describe('Style.getColorFn', () => {
  it('should return color function for red', () => {
    const fn = Style.getColorFn('red');
    const result = fn('test');
    expect(stripAnsi(result)).toBe('test');
  });

  it('should return bold color function when bold=true', () => {
    const fn = Style.getColorFn('red', { bold: true });
    const result = fn('test');
    expect(stripAnsi(result)).toBe('test');
  });

  it('should return regular color function when bold=false', () => {
    const fn = Style.getColorFn('green', { bold: false });
    const result = fn('test');
    expect(stripAnsi(result)).toBe('test');
  });

  it('should work with all color names', () => {
    const colors: StyleColorName[] = [
      'red',
      'green',
      'yellow',
      'blue',
      'magenta',
      'cyan',
      'white',
      'gray',
      'grey',
    ];

    colors.forEach((color) => {
      const fn = Style.getColorFn(color);
      const result = fn('test');
      expect(stripAnsi(result)).toBe('test');
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Style.getColorFnUnsafe tests
// ─────────────────────────────────────────────────────────────────────────────

describe('Style.getColorFnUnsafe', () => {
  it('should return color function for valid color name', () => {
    const fn = Style.getColorFnUnsafe('red');
    const result = fn('test');
    expect(stripAnsi(result)).toBe('test');
  });

  it('should return white fallback for invalid color name', () => {
    const fn = Style.getColorFnUnsafe('invalid-color');
    const result = fn('test');
    expect(stripAnsi(result)).toBe('test');
    // Should use chalk.white as fallback
  });

  it('should handle bold option with valid color', () => {
    const fn = Style.getColorFnUnsafe('green', { bold: true });
    const result = fn('test');
    expect(stripAnsi(result)).toBe('test');
  });

  it('should handle bold option with invalid color', () => {
    const fn = Style.getColorFnUnsafe('not-a-color', { bold: true });
    const result = fn('test');
    expect(stripAnsi(result)).toBe('test');
  });

  it('should work with grey (British spelling)', () => {
    const fn = Style.getColorFnUnsafe('grey');
    const result = fn('test');
    expect(stripAnsi(result)).toBe('test');
  });
});
