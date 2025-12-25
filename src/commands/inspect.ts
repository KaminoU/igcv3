/**
 * Inspect command - Certificate and CSR inspection with conversion and verification.
 * @module commands/inspect
 */

import { Command } from 'commander';
import path from 'path';
import { validateChain } from '../lib/chain-validator';
import type { ConfigService } from '../config/service';
import { getErrorMessage } from '../utils/errors';
import { writeTextFile } from '../utils/file';
import { alignRows, inferFormatFromExtension, Status } from '../utils/formatting';
import { logger } from '../utils/logger';
// Side-effect import: registers ESC key handling for inquirer prompts
// and fuzzypath plugin. Must be imported before any inquirer.prompt() calls.
import '../utils/interrupted-prompt';
import { PromptUtils } from '../utils/prompts';
import { resolveOutputPath } from '../utils/output-path';

import {
  buildJsonOutput,
  buildMatchOnlyOutput,
  displayChainTree,
  displayCliPubKey,
  displayDates,
  displayFingerprints,
  displayPubKey,
  displayRawCertificate,
  displaySerial,
  formatDN,
  getSignatureAlgorithmName,
  handleCliConversion,
  InspectOptions,
  InspectState,
  type JsonKeyVerification,
  loadNativePrivateKey,
  parseDNString,
  parseFile,
  runInteractiveLoop,
  verifyKeyMatch,
} from './inspect/index';

export interface InspectCommandDeps {
  configService: ConfigService;
}

// ─────────────────────────────────────────────────────────────────────────────
// Command Definition
// ─────────────────────────────────────────────────────────────────────────────

export const inspectCommand = new Command('inspect')
  .alias('read')
  .description('Inspect (read) a Certificate or CSR file, with conversion and verification options')
  .argument('[file]', 'Path to the file to inspect')
  .option('--key <path>', 'Check if private key matches the certificate/CSR')
  .option('--format <type>', 'Convert output format (pem, der, text)', 'text')
  .option('--out <file>', 'Output file for conversion (default: stdout)')
  .option('--dates', 'Show only validity dates')
  .option('--subject', 'Show only subject')
  .option('--issuer', 'Show only issuer')
  .option('--serial', 'Show only serial number')
  .option('--serial-format <format>', 'Serial number display format (hex, colon)')
  .option('--modulus', 'Show public key modulus')
  .option('--fingerprint', 'Show certificate fingerprints (SHA1/SHA256)')
  .option('--pubkey', 'Extract public key (PEM format)')
  .option('--chain', 'Show certificate chain with AKI/SKI validation')
  .option('--raw', 'Show raw certificate dump (openssl x509 -text style)')
  .option('--json', 'Output in JSON format (for scripting)')
  .option('--match-only', 'Output only true/false for key verification (requires --key)')
  .action(async (file, options) => {
    await runInspect(file, options);
  });

// ─────────────────────────────────────────────────────────────────────────────
// CLI Display Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Display certificate details in CLI mode.
 */
const displayCertDetails = (
  state: InspectState,
  options: InspectOptions,
  isSpecific: boolean
): void => {
  if (!state.certObj) return;

  if (!isSpecific) logger.output(logger.heading('\n--- X.509 Certificate ---', { color: 'green' }));

  if (!isSpecific || options.subject) {
    logger.output(logger.label('Subject:'));
    logger.output(formatDN(state.certObj.subject.attributes));
  }
  if (!isSpecific || options.issuer) {
    logger.output(logger.label('Issuer:'));
    logger.output(formatDN(state.certObj.issuer.attributes));
  }
  if (!isSpecific || options.dates) {
    displayDates(state);
  }

  if (options.serial) displaySerial(state);
  if (options.fingerprint) displayFingerprints(state);
  if (options.modulus) displayPubKey(state);
  if (options.pubkey) displayCliPubKey(state);
};

/**
 * Display CSR details in CLI mode.
 */
const displayCsrDetails = (
  state: InspectState,
  options: InspectOptions,
  isSpecific: boolean
): void => {
  if (!state.csrObj) return;

  // Get RSA key info for header
  // Note: Forge only parses RSA CSRs; ECDSA/Ed25519 CSRs use the 'native-csr' path
  const rsaKey = state.csrObj.publicKey as import('node-forge').pki.rsa.PublicKey;
  const keyBits = rsaKey.n?.bitLength?.() ?? 0;
  const algoInfo = keyBits > 0 ? `RSA ${keyBits}` : 'RSA';

  if (!isSpecific)
    logger.output(logger.heading(`\n--- Certificate Signing Request (${algoInfo}) ---`));
  if (!isSpecific || options.subject) {
    logger.output(logger.label('Subject:'));
    logger.output(formatDN(state.csrObj.subject.attributes));
  }
  if (!isSpecific) {
    logger.output(logger.label('Public Key Algorithm:'));
    logger.output(`  ${algoInfo}`);
    // Display signature algorithm
    const sigAlgo = getSignatureAlgorithmName(state.csrObj.signatureOid);
    logger.output(logger.label('Signature Algorithm:'));
    logger.output(`  ${sigAlgo}`);
  }
  if (options.modulus) displayPubKey(state);
  if (options.pubkey) displayCliPubKey(state);
};

/**
 * Display native certificate (ECDSA/Ed25519) details in CLI mode.
 */
const displayNativeCertDetails = (
  state: InspectState,
  options: InspectOptions,
  isSpecific: boolean
): void => {
  if (!state.nativeCert) return;

  const cert = state.nativeCert;

  if (!isSpecific)
    logger.output(
      logger.heading('\n--- X.509 Certificate (ECDSA/Ed25519) ---', { color: 'green' })
    );

  if (!isSpecific || options.subject) {
    logger.output(logger.label('Subject:'));
    logger.output(formatDN(parseDNString(cert.subject)));
  }
  if (!isSpecific || options.issuer) {
    logger.output(logger.label('Issuer:'));
    logger.output(formatDN(parseDNString(cert.issuer)));
  }
  if (!isSpecific || options.dates) {
    const now = new Date();
    const notBefore = new Date(cert.validFrom);
    const notAfter = new Date(cert.validTo);
    const isValid = now >= notBefore && now <= notAfter;

    logger.output(
      alignRows([
        { label: 'Not Before', value: notBefore.toISOString() },
        { label: 'Not After', value: notAfter.toISOString() },
        {
          label: 'Status',
          value: isValid ? Status.success('Valid') : Status.error('Expired or Not Yet Valid'),
        },
      ])
    );
  }
  if (options.serial) {
    displaySerial(state);
  }
  if (options.fingerprint) {
    logger.output(
      alignRows([
        { label: 'SHA1', value: cert.fingerprint },
        { label: 'SHA256', value: cert.fingerprint256 },
      ])
    );
  }
  if (options.modulus) {
    displayPubKey(state);
  }
  if (options.pubkey) {
    displayCliPubKey(state);
  }
};

/**
 * Display native CSR (ECDSA/Ed25519) details in CLI mode.
 */
const displayNativeCsrDetails = (
  state: InspectState,
  options: InspectOptions,
  isSpecific: boolean
): void => {
  if (!state.nativeCsr) return;

  const csr = state.nativeCsr;

  // Get algorithm info
  const algo = csr.publicKey.algorithm;
  let algoName = algo.name || 'Unknown';
  if (algo.name === 'ECDSA') {
    const ecAlgo = algo as { namedCurve?: string };
    algoName = `ECDSA (${ecAlgo.namedCurve || 'EC'})`;
  }

  if (!isSpecific) {
    logger.output(logger.heading(`\n--- Certificate Signing Request (${algoName}) ---`));
  }

  if (!isSpecific || options.subject) {
    logger.output(logger.label('Subject:'));
    logger.output(formatDN(parseDNString(csr.subject)));
  }
  if (!isSpecific) {
    logger.output(logger.label('Public Key Algorithm:'));
    logger.output(`  ${algoName}`);
    // Display signature algorithm
    logger.output(logger.label('Signature Algorithm:'));
    logger.output(`  ${csr.signatureAlgorithm.name || 'Unknown'}`);
  }
  if (options.modulus) {
    displayPubKey(state);
  }
  if (options.pubkey) {
    displayCliPubKey(state);
  }
};

/**
 * Display certificate chain with AKI/SKI validation in CLI mode.
 */
const displayChainCli = (state: InspectState): void => {
  if (!state.certChain || state.certChain.length === 0) {
    logger.output(
      logger.notice('No certificate chain found (single certificate or non-bundle file).')
    );
    return;
  }

  const validation = validateChain(state.certChain);
  const chainLinks = validation.links;
  const allValid = validation.allValid;

  // CLI mode always shows details (user explicitly asked for --chain)
  displayChainTree(chainLinks, allValid, true);
};

/** Handler type for CLI display by file type */
type CliDisplayHandler = (
  state: InspectState,
  options: InspectOptions,
  isSpecific: boolean
) => void;

/** Handler map for CLI display by file type */
const CLI_DISPLAY_HANDLERS: Record<NonNullable<InspectState['fileType']>, CliDisplayHandler> = {
  cert: displayCertDetails,
  csr: displayCsrDetails,
  'native-cert': displayNativeCertDetails,
  'native-csr': displayNativeCsrDetails,
};

/**
 * Route CLI display based on file type and options.
 */
const displayCliDetails = (state: InspectState, options: InspectOptions): void => {
  const isSpecific = !!(
    options.dates ||
    options.subject ||
    options.issuer ||
    options.serial ||
    options.modulus ||
    options.fingerprint ||
    options.pubkey ||
    options.chain ||
    options.raw
  );

  // Handle --chain specifically
  if (options.chain) {
    displayChainCli(state);
    return;
  }

  // Handle --raw specifically
  if (options.raw) {
    displayRawCertificate(state);
    return;
  }

  const handler = state.fileType ? CLI_DISPLAY_HANDLERS[state.fileType] : null;
  handler?.(state, options, isSpecific);
};

const resolveSerialFormat = (
  cliValue: string | undefined,
  configValue: string | undefined
): 'hex' | 'colon' => {
  const normalized = (cliValue ?? configValue ?? 'hex').toLowerCase();
  if (normalized === 'hex' || normalized === 'colon') return normalized;
  logger.error(`Invalid serial format '${normalized}'. Use "hex" or "colon".`);
  process.exit(1);
};

// ─────────────────────────────────────────────────────────────────────────────
// CLI Mode
// ─────────────────────────────────────────────────────────────────────────────

/** Key verification result type */
type KeyVerificationResult = { keyVerification: JsonKeyVerification; match: boolean };

/**
 * Perform key verification and return the result.
 * Uses native crypto for universal algorithm support (RSA, ECDSA, Ed25519).
 * @returns Key verification info or undefined if verification failed
 */
const performKeyVerification = (
  state: InspectState,
  keyPath: string
): KeyVerificationResult | undefined => {
  try {
    const nativePrivateKey = loadNativePrivateKey(keyPath);
    state.nativePrivateKey = nativePrivateKey;
    state.keyPath = keyPath;
    state.keyMatch = verifyKeyMatch(state);

    return {
      keyVerification: { keyPath, match: state.keyMatch },
      match: state.keyMatch,
    };
  } catch (e: unknown) {
    logger.error(`Failed to load or verify private key: ${getErrorMessage(e)}`);
    return undefined;
  }
};

/**
 * Handle --match-only mode output.
 * Outputs true/false and exits with appropriate code.
 */
const handleMatchOnlyMode = (
  keyVerificationResult: KeyVerificationResult | undefined,
  useJson: boolean
): never => {
  if (!keyVerificationResult) {
    process.exit(1);
  }
  const match = keyVerificationResult.match;
  if (useJson) {
    logger.output(JSON.stringify(buildMatchOnlyOutput(match)));
  } else {
    logger.output(match ? 'true' : 'false');
  }
  process.exit(match ? 0 : 1);
};

/**
 * Handle JSON output mode.
 * @returns true if JSON was output, false otherwise
 */
const handleJsonOutputMode = async (
  state: InspectState,
  options: InspectOptions,
  keyVerificationResult: KeyVerificationResult | undefined,
  allowedDirs: string[],
  defaultOutputDir: string
): Promise<boolean> => {
  if (!options.json) return false;

  const jsonOutput = buildJsonOutput(state, options.chain || false, {
    keyVerification: keyVerificationResult?.keyVerification,
    autoIncludeChain: true, // Auto-include chain info when bundle detected
  });
  if (jsonOutput) {
    const jsonText = JSON.stringify(jsonOutput, null, 2);
    if (options.out) {
      const baseName = path.basename(state.filePath, path.extname(state.filePath));
      const resolved = await resolveOutputPath({
        out: options.out,
        defaultDir: defaultOutputDir,
        defaultFilename: `${baseName}.json`,
        extension: '.json',
        createDir: true,
        allowedDirs,
      });
      writeTextFile(resolved.filePath, jsonText);
      logger.success(`JSON output saved to ${resolved.filePath}`);
    } else {
      logger.output(jsonText);
    }
  } else {
    logger.error('Unable to generate JSON output for this file type');
  }
  return true;
};

/**
 * Display key verification result in CLI mode.
 */
const displayKeyVerificationCli = (
  state: InspectState,
  keyPath: string,
  keyVerificationResult: KeyVerificationResult
): void => {
  logger.output(logger.bold('\nKey Verification:'));
  if (keyVerificationResult.match) {
    logger.output(Status.success(`Private key matches the ${state.fileType?.toUpperCase()}`));
  } else {
    logger.output(Status.error(`Private key DOES NOT match the ${state.fileType?.toUpperCase()}`));
  }
  logger.output(`   Key File: ${keyPath}`);
};

/**
 * Auto-infer format from output file extension if not explicitly specified.
 */
const autoInferFormat = (options: InspectOptions): void => {
  if (!options.out || (options.format && options.format !== 'text')) return;

  const inferredFormat = inferFormatFromExtension(options.out);
  if (inferredFormat) {
    options.format = inferredFormat;
    logger.debug(`Auto-inferred format '${inferredFormat}' from output extension`);
  }
};

/**
 * Run inspect command in CLI (non-interactive) mode.
 */
const runCliMode = async (
  file: string,
  options: InspectOptions,
  allowedDirs: string[],
  defaultOutputDir: string,
  serialFormat: 'hex' | 'colon'
): Promise<void> => {
  try {
    // Validate --match-only requires --key
    if (options.matchOnly && !options.key) {
      logger.error('--match-only requires --key to be specified');
      process.exit(1);
    }

    const partialState = await parseFile(file);
    const state: InspectState = {
      filePath: file,
      fileType: partialState.fileType || null,
      serialFormat,
      ...partialState,
    };

    // Perform key verification early (needed for JSON and --match-only)
    const keyVerificationResult = options.key
      ? performKeyVerification(state, options.key)
      : undefined;

    // Handle --match-only mode (simple true/false output)
    if (options.matchOnly) {
      handleMatchOnlyMode(keyVerificationResult, !!options.json);
    }

    // Handle JSON output mode
    if (
      await handleJsonOutputMode(
        state,
        options,
        keyVerificationResult,
        allowedDirs,
        defaultOutputDir
      )
    ) {
      return;
    }

    // Auto-infer format from --out extension if --format not specified
    autoInferFormat(options);

    // Handle Conversion
    if (options.format && options.format !== 'text') {
      await handleCliConversion(state, options, allowedDirs);
      return;
    }

    // Display Logic
    displayCliDetails(state, options);

    // Display Key Verification (if --key was provided but not --match-only)
    if (options.key && keyVerificationResult) {
      displayKeyVerificationCli(state, options.key, keyVerificationResult);
    }
  } catch (e: unknown) {
    logger.error(getErrorMessage(e));
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Main Entry Point
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Main entry point for the inspect command.
 * Routes to CLI mode or interactive mode based on arguments.
 */
export const runInspect = async (
  file: string | undefined,
  options: InspectOptions,
  deps?: InspectCommandDeps
): Promise<void> => {
  let configService: ConfigService;
  if (deps?.configService) {
    configService = deps.configService;
  } else {
    const { getContainer } = await import('../services/container');
    configService = getContainer().configService;
  }
  const config = configService.getConfig();
  const allowedDirs = config.storage.paths.allowedOutputDirs;
  const serialFormat = resolveSerialFormat(options.serialFormat, config.ui?.serialFormat);

  if (file) {
    await runCliMode(file, options, allowedDirs, config.storage.paths.output, serialFormat);
  } else {
    // Interactive Selection
    const selectedFile = await PromptUtils.promptCertFile(
      'Select a Certificate or CSR file to inspect:'
    );

    if (selectedFile) {
      await runInteractiveLoop(selectedFile, allowedDirs, serialFormat);
    }
  }
};
