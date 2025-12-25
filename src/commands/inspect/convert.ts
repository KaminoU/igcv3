/**
 * Format conversion utilities for certificates and CSRs.
 * @module inspect/convert
 */

import { X509Certificate } from 'crypto';
import fs from 'fs/promises';
import inquirer from 'inquirer';
import forge from 'node-forge';
import { getErrorMessage } from '../../utils/errors';
import { ensureParentDirAsync } from '../../utils/file';
import { handleEscInterrupt } from '../../utils/interrupted-prompt';
import { logger } from '../../utils/logger';
import { assertAllowedOutputPath, ensureAllowedOutputDirs } from '../../utils/output-path';
import { getPathModule } from '../../utils/path-utils';
import { InspectOptions, InspectState } from './types';

// ─────────────────────────────────────────────────────────────────────────────
// Format Conversion
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Convert certificate to specified format.
 */
export const convertCertToFormat = (
  certObj: forge.pki.Certificate,
  format: 'pem' | 'der'
): string | Buffer => {
  if (format === 'pem') {
    return forge.pki.certificateToPem(certObj);
  }
  const asn1 = forge.pki.certificateToAsn1(certObj);
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary');
};

/**
 * Convert CSR to specified format.
 */
export const convertCsrToFormat = (
  csrObj: forge.pki.CertificateSigningRequest,
  format: 'pem' | 'der'
): string | Buffer => {
  if (format === 'pem') {
    return forge.pki.certificationRequestToPem(csrObj);
  }
  const asn1 = forge.pki.certificationRequestToAsn1(csrObj);
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary');
};

/**
 * Convert native certificate (ECDSA/Ed25519) to specified format.
 */
export const convertNativeCertToFormat = (
  nativeCert: X509Certificate,
  format: 'pem' | 'der'
): string | Buffer => {
  if (format === 'pem') {
    return nativeCert.toString();
  }
  return nativeCert.raw;
};

// ─────────────────────────────────────────────────────────────────────────────
// Output Handling
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Write conversion output to file or stdout.
 */
export const writeConversionOutput = async (
  output: string | Buffer,
  format: string,
  outPath: string | undefined,
  allowedDirs: string[]
): Promise<void> => {
  if (outPath) {
    const normalizedAllowedDirs = ensureAllowedOutputDirs(allowedDirs);
    const candidatePath = getPathModule(outPath).resolve(outPath);
    await assertAllowedOutputPath(candidatePath, normalizedAllowedDirs);
    await ensureParentDirAsync(outPath);
    await fs.writeFile(outPath, output);
    logger.success(`Converted to ${format.toUpperCase()} and saved to ${outPath}`);
  } else if (format === 'der') {
    logger.warn('Binary DER format cannot be displayed in terminal.');
    logger.info('Use --out <file> to save the DER output to a file.');
  } else {
    process.stdout.write(output as string);
  }
};

/** Converter type for format conversion */
type FormatConverter = (state: InspectState, format: 'pem' | 'der') => string | Buffer | null;

/** Shared handler map for format conversion by file type (used by CLI and interactive modes) */
const FORMAT_CONVERTERS: Partial<Record<NonNullable<InspectState['fileType']>, FormatConverter>> = {
  cert: (s, f) => (s.certObj ? convertCertToFormat(s.certObj, f) : null),
  csr: (s, f) => (s.csrObj ? convertCsrToFormat(s.csrObj, f) : null),
  'native-cert': (s, f) => (s.nativeCert ? convertNativeCertToFormat(s.nativeCert, f) : null),
};

/**
 * Handle CLI conversion (--format option).
 */
export const handleCliConversion = async (
  state: InspectState,
  options: InspectOptions,
  allowedDirs: string[]
): Promise<void> => {
  if (!options.format || options.format === 'text') return;

  const format = options.format as 'pem' | 'der';
  const converter = state.fileType ? FORMAT_CONVERTERS[state.fileType] : null;
  const output = converter?.(state, format) ?? '';

  await writeConversionOutput(output, format, options.out, allowedDirs);
};

// ─────────────────────────────────────────────────────────────────────────────
// Interactive Conversion
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Prompt user to pause (press Enter to continue).
 * Silently handles ESC key to return without error.
 */
export const pause = async (): Promise<void> => {
  logger.output('');
  try {
    await inquirer.prompt([
      { type: 'input', name: 'pause', message: 'Press Enter to continue...' },
    ]);
  } catch (error: unknown) {
    // Silently handle ESC - just return to previous menu
    if (handleEscInterrupt(error)) return;
    throw error;
  }
};

/**
 * Interactive format conversion with save prompt.
 */
export const convertFormat = async (state: InspectState, allowedDirs: string[]): Promise<void> => {
  const targetFormat = state.fileFormat === 'PEM' ? 'der' : 'pem';
  const converter = state.fileType ? FORMAT_CONVERTERS[state.fileType] : null;
  const output = converter?.(state, targetFormat) ?? null;

  if (output) {
    const displayFormat = targetFormat.toUpperCase();
    logger.output(logger.label(`\nConverted to ${displayFormat}:`));
    if (targetFormat === 'pem') {
      const pemText = typeof output === 'string' ? output : output.toString('utf8');
      logger.output(pemText);
    } else {
      logger.output(logger.muted('(Binary DER data)'));
    }

    let save: boolean;
    try {
      const answer = await inquirer.prompt([
        {
          type: 'confirm',
          name: 'save',
          message: `Save ${displayFormat} to file?`,
          default: false,
        },
      ]);
      save = answer.save;
    } catch (error: unknown) {
      if (handleEscInterrupt(error, 'Conversion cancelled.')) return;
      throw error;
    }

    if (save) {
      const pathModule = getPathModule(state.filePath);
      const defaultName =
        pathModule.basename(state.filePath, pathModule.extname(state.filePath)) +
        (targetFormat === 'pem' ? '.pem' : '.der');

      let filename: string;
      try {
        const answer = await inquirer.prompt([
          {
            type: 'input',
            name: 'filename',
            message: 'Filename (will be saved in ./certs/):',
            default: defaultName,
            validate: (input: string) => {
              if (input.includes('/') || input.includes('\\')) {
                return 'Please enter only a filename, not a path';
              }
              if (!input.trim()) {
                return 'Filename cannot be empty';
              }
              return true;
            },
          },
        ]);
        filename = answer.filename;
      } catch (error: unknown) {
        if (handleEscInterrupt(error, 'Save cancelled.')) return;
        throw error;
      }

      const dest = `./certs/${filename}`;
      try {
        const normalizedAllowedDirs = ensureAllowedOutputDirs(allowedDirs);
        const candidatePath = getPathModule(dest).resolve(dest);
        await assertAllowedOutputPath(candidatePath, normalizedAllowedDirs);
        await ensureParentDirAsync(dest);
        await fs.writeFile(dest, output);
        logger.success(`Saved to ${dest}`);
      } catch (e: unknown) {
        logger.error(`Failed to save file: ${getErrorMessage(e)}`);
      }
    }
  } else {
    logger.error('Conversion not supported for this file type.');
  }
  await pause();
};
