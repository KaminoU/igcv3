import { format as formatDate } from 'date-fns';
import { format as utilFormat } from 'util';
import { Style, type StyleColorName } from './style';

/** @ignore */
type ColorFunction = (text: string) => string;
/** @ignore */
type LogFunction = (message: string) => void;

export type LoggerColorName = StyleColorName;

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
  SILENT = 4,
}

/** Mapping from string log level names to LogLevel enum values. */
export const LOG_LEVEL_MAP: Readonly<Record<string, LogLevel>> = {
  debug: LogLevel.DEBUG,
  info: LogLevel.INFO,
  warn: LogLevel.WARN,
  error: LogLevel.ERROR,
  silent: LogLevel.SILENT,
} as const;

export interface LoggerIcons {
  debug: string;
  info: string;
  success: string;
  warn: string;
  error: string;
}

export interface LoggerColors {
  debug: string;
  info: string;
  success: string;
  warn: string;
  error: string;
}

export interface LoggerConfig {
  level: LogLevel;
  showTimestamp: boolean;
  timestampFormat: string;
  showPid: boolean;
  showIcons: boolean;
  icons: LoggerIcons;
  colors: LoggerColors;
}

const DEFAULT_ICONS: LoggerIcons = {
  debug: '🔎',
  info: '📄',
  success: '✅',
  warn: '🚨',
  error: '❌',
};

const DEFAULT_COLORS: LoggerColors = {
  debug: 'magenta',
  info: 'blue',
  success: 'green',
  warn: 'yellow',
  error: 'red',
};

/**
 * Simple Logger utility for consistent CLI output.
 * Supports multiple log levels and configuration.
 */
export class Logger {
  private config: LoggerConfig = {
    level: LogLevel.INFO,
    showTimestamp: false,
    timestampFormat: 'yyyy-MM-dd HH:mm:ss',
    showPid: false,
    showIcons: true,
    icons: { ...DEFAULT_ICONS },
    colors: { ...DEFAULT_COLORS },
  };

  /**
   * Configure the logger with partial settings.
   */
  configure(
    config: Partial<Omit<LoggerConfig, 'icons' | 'colors'>> & {
      icons?: Partial<LoggerIcons>;
      colors?: Partial<LoggerColors>;
    }
  ): void {
    this.config = {
      ...this.config,
      ...config,
      icons: { ...this.config.icons, ...(config.icons || {}) },
      colors: { ...this.config.colors, ...(config.colors || {}) },
    };
  }

  /**
   * Set the current log level.
   */
  setLevel(level: LogLevel): void {
    this.config.level = level;
  }

  /**
   * Get the current log level.
   */
  getLevel(): LogLevel {
    return this.config.level;
  }

  /**
   * Check if logger is in silent mode.
   */
  isSilent(): boolean {
    return this.config.level === LogLevel.SILENT;
  }

  /**
   * Resolves the log level based on CLI options and current configuration.
   * Priority: Silent > Debug > LogLevel Option > Current Level
   */
  resolveLogLevel(
    options: { silent?: boolean; debug?: boolean; logLevel?: string },
    currentLevel: LogLevel
  ): LogLevel {
    if (options.silent) {
      return LogLevel.SILENT;
    }
    if (options.debug) {
      return LogLevel.DEBUG;
    }
    if (options.logLevel) {
      const level = LOG_LEVEL_MAP[options.logLevel.toLowerCase()];
      if (level !== undefined) return level;
    }
    return currentLevel;
  }

  private getTimestamp(): string {
    return formatDate(new Date(), this.config.timestampFormat);
  }

  /**
   * Apply styling to a message (color, bold, hex).
   * @param message - Text to style
   * @param options - Styling options
   * @returns Styled string with ANSI codes
   */
  style(
    message: string,
    options?: { color?: LoggerColorName; bold?: boolean; hex?: string }
  ): string {
    return Style.apply(message, {
      color: options?.color,
      bold: options?.bold,
      hex: options?.hex,
    });
  }

  /**
   * Apply bold styling to a message.
   * @param message - Text to make bold
   * @returns Bold string with ANSI codes
   */
  bold(message: string): string {
    return Style.bold(message);
  }

  /**
   * Format a heading (bold + color).
   * @param message - Heading text
   * @param options - Color options (default: blue)
   * @returns Styled heading string
   */
  heading(message: string, options?: { color?: LoggerColorName; hex?: string }): string {
    return this.style(message, {
      color: options?.color ?? 'blue',
      bold: true,
      hex: options?.hex,
    });
  }

  /**
   * Format a label (yellow text).
   * @param message - Label text
   * @returns Yellow-styled string
   */
  label(message: string): string {
    return this.style(message, { color: 'yellow' });
  }

  /**
   * Format a notice (yellow text, alias for label).
   * @param message - Notice text
   * @returns Yellow-styled string
   */
  notice(message: string): string {
    return this.style(message, { color: 'yellow' });
  }

  /**
   * Format muted/secondary text (gray).
   * @param message - Text to mute
   * @returns Gray-styled string
   */
  muted(message: string): string {
    return this.style(message, { color: 'gray' });
  }

  private getColor(colorName: string): ColorFunction {
    return Style.getColorFnUnsafe(colorName);
  }

  private format(
    levelLabel: string,
    iconKey: keyof LoggerIcons,
    message: string,
    colorKey: keyof LoggerColors
  ): string {
    const parts: string[] = [];
    const colorFn = this.getColor(this.config.colors[colorKey]);

    // Level
    parts.push(levelLabel);

    // Icon
    if (this.config.showIcons) {
      parts.push(this.config.icons[iconKey]);
    }

    // Timestamp
    if (this.config.showTimestamp) {
      parts.push(this.getTimestamp());
    }

    // PID
    if (this.config.showPid) {
      parts.push(`PID:${process.pid}`);
    }

    const prefix = `[${parts.join(' ')}]`;
    return `${colorFn(prefix)} ::: ${message}`;
  }

  private writeStdout(message: string): void {
    const normalized = message.endsWith('\n') ? message : `${message}\n`;
    process.stdout.write(normalized);
  }

  private writeStderr(message: string): void {
    const normalized = message.endsWith('\n') ? message : `${message}\n`;
    process.stderr.write(normalized);
  }

  /**
   * Log a debug message (only visible if level is DEBUG).
   * Format: [DEBUG 🔎 TIMESTAMP] ::: message
   */
  debug(message: string, ...args: unknown[]): void {
    if (this.config.level <= LogLevel.DEBUG) {
      const formatted = this.format('DEBUG', 'debug', message, 'debug');
      const line = utilFormat(this.style(formatted, { color: 'gray' }), ...args);
      this.writeStdout(line);
    }
  }

  /**
   * Log an info message.
   * Standard CLI: Icon Message
   * Verbose/Timestamp: [INFO 📄 TIMESTAMP] ::: message
   */
  info(message: string): void {
    this.logGeneric(LogLevel.INFO, 'INFO', 'info', message, 'info', (m) => this.writeStdout(m));
  }

  /**
   * Log a success message.
   */
  success(message: string): void {
    this.logGeneric(LogLevel.INFO, 'SUCCESS', 'success', message, 'success', (m) =>
      this.writeStdout(m)
    );
  }

  /**
   * Log a warning message.
   * Outputs to stderr as warnings are diagnostic messages.
   */
  warn(message: string): void {
    this.logGeneric(LogLevel.WARN, 'WARN', 'warn', message, 'warn', (m) => this.writeStderr(m));
  }

  /**
   * Log an error message.
   */
  error(message: string, error?: unknown): void {
    // Always log errors to stderr, even in silent mode (unless explicitly suppressed, but usually errors should be seen)
    // However, if level is SILENT, we might want to suppress everything.
    // But standard CLI practice: silent suppresses stdout, but stderr might still be useful for critical failures.
    // Let's respect the level strictly for now, but maybe we should allow ERROR even in SILENT?
    // The user asked: "silent prime sur le log error... pour moi le log error ne devrait pas, en aucun cas être réduit au silence par le --silent"

    // So, we force log if it's an error, OR we change the logic of SILENT.
    // Let's make ERROR visible even if level is SILENT, unless we introduce a "QUIET" mode vs "SILENT".
    // But typically --silent means "no output".
    // If the user wants errors, maybe they shouldn't use --silent?
    // BUT, if the script fails, you want to know why.

    // Let's allow ERROR logs if level is SILENT, but only the message, not the stack trace unless debug.
    // Actually, let's just check if we are in SILENT mode.
    const isSilent = this.config.level === LogLevel.SILENT;

    // Force error logging even in SILENT mode
    this.logGeneric(
      LogLevel.ERROR,
      'ERROR',
      'error',
      message,
      'error',
      (m) => this.writeStderr(m),
      true
    );
    if (this.config.level <= LogLevel.ERROR && error) {
      if (this.config.level <= LogLevel.DEBUG) {
        if (error instanceof Error) {
          this.writeStderr(error.stack || error.message);
        } else {
          this.writeStderr(utilFormat('%O', error));
        }
      } else if (!isSilent) {
        // Don't show hint in silent mode, just the error above
        this.writeStderr(
          this.style('  (Use --debug to see full error details)', { color: 'gray' })
        );
      }
    }
  }

  private logGeneric(
    level: LogLevel,
    label: string,
    iconKey: keyof LoggerIcons,
    message: string,
    colorKey: keyof LoggerColors,
    logFn: LogFunction,
    force: boolean = false
  ): void {
    if (!force && this.config.level > level) return;

    if (this.shouldShowDetails()) {
      logFn(this.format(label, iconKey, message, colorKey));
    } else {
      this.logSimple(level, iconKey, message, colorKey, logFn);
    }
  }

  private shouldShowDetails(): boolean {
    return this.config.showTimestamp || this.config.showPid;
  }

  private logSimple(
    level: LogLevel,
    iconKey: keyof LoggerIcons,
    message: string,
    colorKey: keyof LoggerColors,
    logFn: LogFunction
  ): void {
    const colorFn = this.getColor(this.config.colors[colorKey]);
    const icon = this.config.showIcons ? colorFn(this.config.icons[iconKey]) : '';
    const msg = this.colorizeMessage(level, message, colorFn);
    logFn(`${icon} ${msg}`.trim());
  }

  private colorizeMessage(level: LogLevel, message: string, colorFn: ColorFunction): string {
    return level === LogLevel.WARN || level === LogLevel.ERROR ? colorFn(message) : message;
  }

  /**
   * Print a raw message (useful for banners or tables).
   * Treated as INFO level - respects silent mode.
   */
  raw(message: string): void {
    if (this.config.level <= LogLevel.INFO) {
      this.writeStdout(message);
    }
  }

  /**
   * Print output data (results, tables, JSON).
   * Always prints regardless of log level - use for user-requested data.
   * This is different from raw() which respects silent mode.
   */
  output(message: string): void {
    this.writeStdout(message);
  }
}

export const logger = new Logger();
export const createLogger = (): Logger => new Logger();
