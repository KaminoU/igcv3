import { Style } from './style';

/**
 * Clears the terminal screen unconditionally.
 * The caller is responsible for checking config/env before calling.
 */
export const clearScreen = (): void => {
  // Robust clear screen using ANSI escape codes
  // \x1b[2J: Clear entire screen
  // \x1b[3J: Clear scrollback buffer
  // \x1b[H: Move cursor to top-left (0,0)
  process.stdout.write('\x1b[2J\x1b[3J\x1b[H');
};

/**
 * Row definition for aligned output
 */
export interface AlignedRow {
  label: string;
  value: string;
  formattedLabel?: string;
}

/**
 * Formats an array of rows with aligned labels and values.
 * @param rows - Array of label/value pairs to format
 * @returns Formatted string with aligned columns
 */
export const alignRows = (rows: AlignedRow[]): string => {
  if (rows.length === 0) return '';
  const maxLen = Math.max(...rows.map((r) => r.label.length));
  return rows
    .map((row) => {
      const padding = ' '.repeat(maxLen - row.label.length);
      const label = row.formattedLabel || Style.cyan(row.label);
      return `  ${padding}${label} : ${Style.white(row.value)}`;
    })
    .join('\n');
};

/**
 * Converts a Buffer (DER) to PEM format.
 * @param buffer - The DER-encoded buffer
 * @param type - The PEM type (default: 'CERTIFICATE')
 * @returns PEM-encoded string
 */
export const bufferToPem = (buffer: Buffer, type: string = 'CERTIFICATE'): string => {
  const base64 = buffer.toString('base64');
  const lines = base64.match(/.{1,64}/g) || [];
  return `-----BEGIN ${type}-----\n${lines.join('\n')}\n-----END ${type}-----`;
};

/**
 * Converts a PEM string to DER buffer.
 * @param pem - The PEM-encoded string
 * @returns DER-encoded buffer
 */
export const pemToDer = (pem: string): Buffer => {
  // Extract base64 content between BEGIN and END markers
  const base64 = pem
    .replace(/-----BEGIN [^-]+-----/, '')
    .replace(/-----END [^-]+-----/, '')
    .replace(/\s/g, '');
  return Buffer.from(base64, 'base64');
};

/**
 * Infer output format from file extension.
 * @param filePath - Output file path
 * @returns Inferred format ('pem', 'der') or undefined if not inferrable
 */
const FORMAT_MAP: Record<string, 'pem' | 'der'> = {
  der: 'der',
  pem: 'pem',
};

export const inferFormatFromExtension = (filePath: string): 'pem' | 'der' | undefined => {
  const ext = filePath.toLowerCase().split('.').pop();
  return ext ? FORMAT_MAP[ext] : undefined;
};

/**
 * Status display helpers for UI output (distinct from Logger which handles operational logs).
 * Use these for displaying validation results, match/mismatch states, and structured output.
 */
export const Status = {
  /** Green checkmark with message */
  success: (msg: string): string => Style.green(`✅ ${msg}`),
  /** Red cross with message */
  error: (msg: string): string => Style.red(`❌ ${msg}`),
  /** Yellow warning with message */
  warn: (msg: string): string => Style.yellow(`⚠️ ${msg}`),
  /** Blue info with message */
  info: (msg: string): string => Style.blue(`ℹ️ ${msg}`),
};
