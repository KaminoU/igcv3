/**
 * File saving utilities for generate command.
 * @module generate/io
 */

import ora from 'ora';
import path from 'path';
import { AppConfig } from '../../config/schema';
import type { GeneratedKeyPair, PkiService } from '../../services/pki.service';
import { handleExistingFiles } from '../../utils/file';
import { logger } from '../../utils/logger';
import { GenerateOptions } from './types';

// ─────────────────────────────────────────────────────────────────────────────
// File Saving
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Save generated key pair and CSR to files.
 */
export const saveGeneratedFiles = async (
  pkiService: PkiService,
  keyPair: GeneratedKeyPair,
  csrContent: string | Buffer,
  paths: { outDir: string; keyPath: string; csrPath: string },
  config: AppConfig,
  options: GenerateOptions,
  isSilent: boolean,
  spinner: ora.Ora
): Promise<void> => {
  const { outDir, keyPath, csrPath } = paths;

  const filesToCheck = [csrPath];
  // Only check keyPath if we are NOT using an existing key OR if the existing key is different from target
  const isSameKeyFile = options.key && path.resolve(options.key) === path.resolve(keyPath);

  if (!isSameKeyFile) {
    filesToCheck.push(keyPath);
  }

  // Use centralized conflict handling from utils/file
  const conflictResult = handleExistingFiles(filesToCheck, {
    strategy: config.storage.conflict.strategy,
    force: options.force,
    archiveDir: config.storage.paths.archive
      ? path.resolve(config.storage.paths.archive)
      : undefined,
    archiveFormat: config.storage.conflict.archiveFormat,
  });

  // Log conflict resolution actions
  for (const { to } of conflictResult.archived) {
    logger.info(`Archived existing file to: ${to}`);
  }
  for (const file of conflictResult.deleted) {
    logger.debug(`Removed existing file (overwrite): ${file}`);
  }

  if (!isSilent) spinner.start(`Saving files to ${outDir}...`);

  if (!isSameKeyFile) {
    // Use PEM string directly - works for both RSA and ECC
    await pkiService.savePrivateKey(keyPath, keyPair.privateKeyPem, config.pki.keys.encoding);
  }

  await pkiService.savePublicDoc(csrPath, csrContent);

  if (!isSilent) spinner.succeed('Files saved successfully!');

  if (!isSameKeyFile) {
    logger.success(`  ➜ Private Key: ${keyPath}`);
  } else {
    logger.info(`  ➜ Private Key: ${keyPath} (Skipped, same as input)`);
  }
  logger.success(`  ➜ CSR:         ${csrPath}`);
};
