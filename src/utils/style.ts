import chalk from 'chalk';

/** @ignore */
type StyleFunction = (text: string) => string;

export type StyleColorName =
  | 'red'
  | 'green'
  | 'yellow'
  | 'blue'
  | 'magenta'
  | 'cyan'
  | 'white'
  | 'gray'
  | 'grey';

const COLOR_MAP: Record<StyleColorName, StyleFunction> = {
  red: chalk.red,
  green: chalk.green,
  yellow: chalk.yellow,
  blue: chalk.blue,
  magenta: chalk.magenta,
  cyan: chalk.cyan,
  white: chalk.white,
  gray: chalk.gray,
  grey: chalk.grey,
} as const;

const BOLD_COLOR_MAP: Record<StyleColorName, StyleFunction> = {
  red: chalk.bold.red,
  green: chalk.bold.green,
  yellow: chalk.bold.yellow,
  blue: chalk.bold.blue,
  magenta: chalk.bold.magenta,
  cyan: chalk.bold.cyan,
  white: chalk.bold.white,
  gray: chalk.bold.gray,
  grey: chalk.bold.grey,
} as const;

export interface StyleApplyOptions {
  color?: StyleColorName;
  bold?: boolean;
  /** Takes precedence over `color` if provided. */
  hex?: string;
}

/**
 * Shared styling helpers (chalk-backed), kept independent from logger.
 */
export class Style {
  static apply(message: string, options?: StyleApplyOptions): string {
    if (!options) return message;

    if (options.hex) {
      const fn: StyleFunction = options.bold ? chalk.bold.hex(options.hex) : chalk.hex(options.hex);
      return fn(message);
    }

    if (options.color) {
      const map = options.bold ? BOLD_COLOR_MAP : COLOR_MAP;
      return map[options.color](message);
    }

    if (options.bold) {
      return chalk.bold(message);
    }

    return message;
  }

  static bold(message: string): string {
    return chalk.bold(message);
  }

  static hex(message: string, hex: string, options?: { bold?: boolean }): string {
    const fn: StyleFunction = options?.bold ? chalk.bold.hex(hex) : chalk.hex(hex);
    return fn(message);
  }

  static getColorFn(color: StyleColorName, options?: { bold?: boolean }): StyleFunction {
    const map = options?.bold ? BOLD_COLOR_MAP : COLOR_MAP;
    return map[color];
  }

  static getColorFnUnsafe(colorName: string, options?: { bold?: boolean }): StyleFunction {
    if ((colorName as StyleColorName) in COLOR_MAP) {
      return this.getColorFn(colorName as StyleColorName, options);
    }
    return chalk.white;
  }

  static red(message: string): string {
    return COLOR_MAP.red(message);
  }
  static green(message: string): string {
    return COLOR_MAP.green(message);
  }
  static yellow(message: string): string {
    return COLOR_MAP.yellow(message);
  }
  static blue(message: string): string {
    return COLOR_MAP.blue(message);
  }
  static magenta(message: string): string {
    return COLOR_MAP.magenta(message);
  }
  static cyan(message: string): string {
    return COLOR_MAP.cyan(message);
  }
  static white(message: string): string {
    return COLOR_MAP.white(message);
  }
  static gray(message: string): string {
    return COLOR_MAP.gray(message);
  }
  static grey(message: string): string {
    return COLOR_MAP.grey(message);
  }
}
