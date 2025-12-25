/**
 * Interactive mode for certificate/CSR inspection.
 * @module inspect/interactive
 */

import inquirer from 'inquirer';
import forge from 'node-forge';
import { validateChain } from '../../lib/chain-validator';
import { getErrorMessage } from '../../utils/errors';
import { writeBinaryFile, writeTextFile } from '../../utils/file';
import { alignRows, clearScreen, Status } from '../../utils/formatting';
import { handleEscInterrupt } from '../../utils/interrupted-prompt';
import { assertAllowedOutputPath, ensureAllowedOutputDirs } from '../../utils/output-path';
import { logger } from '../../utils/logger';
import { PromptUtils } from '../../utils/prompts';
import { getPathModule } from '../../utils/path-utils';
import { convertFormat, pause } from './convert';
import {
  displayChainTree,
  displayDates,
  displayDetails,
  displayDN,
  displayFingerprints,
  displayRawCertificate,
  displaySANs,
  displaySerial,
} from './display';
import { loadNativePrivateKey, parseFile, verifyKeyMatch } from './parser';
import { ActionAnswer, InspectState, SerialFormat } from './types';

// ─────────────────────────────────────────────────────────────────────────────
// Header Display
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Print interactive mode header with file info.
 */
export const printHeader = (state: InspectState): void => {
  clearScreen();
  logger.output(logger.heading('🔍 Inspector Mode'));
  logger.output(logger.muted('----------------------------------------'));

  let fileTypeStr = state.fileType?.toUpperCase();
  if (state.certChain && state.certChain.length > 1) {
    fileTypeStr += ` (Bundle: ${state.certChain.length})`;
  }

  const pathModule = getPathModule(state.filePath);
  logger.output(
    `📂 File: ${logger.style(pathModule.basename(state.filePath), { color: 'yellow' })} (${fileTypeStr} - ${state.fileFormat})`
  );

  if (state.keyPath) {
    const keyPathModule = getPathModule(state.keyPath);
    const status = state.keyMatch
      ? Status.success('Verified (Matches)')
      : Status.error('Mismatch (Invalid Key)');
    logger.output(
      `🔑 Key : ${logger.style(keyPathModule.basename(state.keyPath), { color: 'yellow' })} [${status}]`
    );
  } else {
    logger.output(`🔑 Key : ${logger.muted('[None]')}`);
  }
  logger.output(logger.muted('----------------------------------------\n'));
};

// ─────────────────────────────────────────────────────────────────────────────
// File & Key Handlers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Handle file change in interactive mode.
 */
export const handleFileChange = async (state: InspectState): Promise<InspectState> => {
  let file: string;
  try {
    file = await PromptUtils.promptCertFile('Select a Certificate or CSR file:');
  } catch (e: unknown) {
    // Prompt sans EXIT → message
    if (handleEscInterrupt(e, 'File selection cancelled.')) return state;
    throw e;
  }

  try {
    const newState = await parseFile(file);
    return {
      ...state,
      ...newState,
      keyPath: undefined,
      nativePrivateKey: undefined,
      keyMatch: undefined,
    };
  } catch (e: unknown) {
    logger.error(getErrorMessage(e));
    await pause();
    return state;
  }
};

/**
 * Handle key loading in interactive mode.
 * Uses native crypto for universal algorithm support (RSA, ECDSA, Ed25519).
 */
export const handleKeyLoad = async (state: InspectState): Promise<InspectState> => {
  let keyFile: string;
  try {
    keyFile = await PromptUtils.promptKeyFile('Select a Private Key file:');
  } catch (e: unknown) {
    // Prompt sans EXIT → message
    if (handleEscInterrupt(e, 'Key selection cancelled.')) return state;
    throw e;
  }

  try {
    const nativePrivateKey = loadNativePrivateKey(keyFile);
    const newState = { ...state, keyPath: keyFile, nativePrivateKey };
    newState.keyMatch = verifyKeyMatch(newState);
    return newState;
  } catch (e: unknown) {
    logger.error(`Failed to load key: ${getErrorMessage(e)}`);
    await pause();
    return { ...state, keyPath: undefined };
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Public Key Management
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Interactive public key management submenu.
 */
export const managePubKey = async (state: InspectState, allowedDirs: string[]): Promise<void> => {
  let key: forge.pki.PublicKey | undefined;
  if (state.fileType === 'cert') key = state.certObj?.publicKey;
  if (state.fileType === 'csr') key = state.csrObj?.publicKey || undefined;

  if (!key) {
    logger.output(logger.notice('No public key found in this file.'));
    await pause();
    return;
  }

  const rsaKey = key as forge.pki.rsa.PublicKey;
  const modulus = rsaKey.n.toString(16);

  let inSubMenu = true;
  while (inSubMenu) {
    clearScreen();
    logger.output(logger.heading('🔍 Inspector Mode > Public Key'));
    logger.output(logger.muted('----------------------------------------'));

    logger.output(
      alignRows([
        { label: 'Algorithm', value: 'RSA' },
        { label: 'Length', value: `${rsaKey.n.bitLength()} bits` },
        { label: 'Modulus', value: `${modulus.substring(0, 64)}...` },
      ])
    );
    logger.output(logger.muted('----------------------------------------\n'));

    let subAction: string;
    try {
      const answer = await inquirer.prompt([
        {
          type: 'list',
          name: 'subAction',
          message: 'Public Key Actions:',
          choices: [
            { name: '📜 Show Full Modulus', value: 'show_modulus' },
            { name: '💾 Export Public Key (PEM)', value: 'export_pem' },
            { name: '🆔 Calculate Key Fingerprint (SHA256)', value: 'fingerprint' },
            new inquirer.Separator(),
            { name: '⬅️  Back', value: 'back' },
          ],
        },
      ]);
      subAction = answer.subAction;
    } catch (error: unknown) {
      // Menu avec Back explicite → silencieux
      if (handleEscInterrupt(error)) {
        inSubMenu = false;
        continue;
      }
      throw error;
    }

    const handleBack = async () => {
      inSubMenu = false;
    };

    const handleShowModulus = async () => {
      logger.output(logger.label('\nModulus (Hex):'));
      logger.output(modulus.match(/.{1,64}/g)?.join('\n') ?? '');
      await pause();
    };

    const handleExportPem = async () => {
      const pem = forge.pki.publicKeyToPem(rsaKey);
      logger.output(logger.label('\nPublic Key (PEM):'));
      logger.output(pem);

      const { save } = await inquirer.prompt([
        { type: 'confirm', name: 'save', message: 'Save to file?', default: false },
      ]);

      if (save) {
        const { filename } = await inquirer.prompt([
          {
            type: 'input',
            name: 'filename',
            message: 'Filename (will be saved in ./certs/):',
            default: 'public.pem',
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
        const dest = `./certs/${filename}`;
        try {
          const normalizedAllowedDirs = ensureAllowedOutputDirs(allowedDirs);
          const candidatePath = getPathModule(dest).resolve(dest);
          await assertAllowedOutputPath(candidatePath, normalizedAllowedDirs);
          writeTextFile(dest, pem);
          logger.success(`Saved to ${dest}`);
        } catch (e: unknown) {
          logger.error(`Failed to save file: ${getErrorMessage(e)}`);
        }
        await pause();
      } else {
        await pause();
      }
    };

    const handleFingerprint = async () => {
      const asn1 = forge.pki.publicKeyToAsn1(rsaKey);
      const der = forge.asn1.toDer(asn1).getBytes();
      const md = forge.md.sha256.create();
      md.update(der);
      const fingerprint = md.digest().toHex();

      logger.output('');
      logger.output(
        alignRows([{ label: 'SHA256 (SPKI)', value: logger.style(fingerprint, { color: 'cyan' }) }])
      );
      await pause();
    };

    const handlers: Record<string, () => Promise<void>> = {
      back: handleBack,
      show_modulus: handleShowModulus,
      export_pem: handleExportPem,
      fingerprint: handleFingerprint,
    };

    const handler = handlers[subAction];
    if (handler) {
      await handler();
    }
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Chain Management
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Interactive chain management submenu.
 */
export const manageChain = async (state: InspectState, allowedDirs: string[]): Promise<void> => {
  if (!state.certChain || state.certChain.length === 0) {
    logger.output(logger.notice('No certificate chain found (single certificate).'));
    await pause();
    return;
  }

  const certChain = state.certChain;
  const validation = validateChain(certChain);
  const chainLinks = validation.links;
  const allValid = validation.allValid;

  let inSubMenu = true;
  let showDetails = false;

  while (inSubMenu) {
    clearScreen();
    displayChainTree(chainLinks, allValid, showDetails);

    const detailsLabel = showDetails ? '🔍 Hide AKI/SKI Details' : '🔍 Show AKI/SKI Details';

    let subAction: string;
    try {
      const answer = await inquirer.prompt([
        {
          type: 'list',
          name: 'subAction',
          message: 'Chain Actions:',
          choices: [
            { name: '💾 Export a Certificate', value: 'export' },
            { name: detailsLabel, value: 'toggle_details' },
            new inquirer.Separator(),
            { name: '⬅️  Back', value: 'back' },
          ],
        },
      ]);
      subAction = answer.subAction;
    } catch (error: unknown) {
      // Menu avec Back explicite → silencieux
      if (handleEscInterrupt(error)) {
        inSubMenu = false;
        continue;
      }
      throw error;
    }

    const handleToggleDetails = async () => {
      showDetails = !showDetails;
    };

    const handleBack = async () => {
      inSubMenu = false;
    };

    const handleExport = async () => {
      const choices: (inquirer.ListChoiceOptions | inquirer.Separator)[] = certChain.map(
        (cert, index) => {
          const subjectCn = cert.subject.getField('CN')?.value || 'Unknown';
          let type = 'Intermediate';
          if (index === 0) type = 'Leaf';
          if (index === certChain.length - 1 && certChain.length > 1) type = 'Root';

          return {
            name: `${index + 1}. ${subjectCn} (${type})`,
            value: index,
          };
        }
      );

      choices.push(new inquirer.Separator());
      choices.push({ name: '⬅️  Cancel', value: -1 });

      let certIndex: number;
      try {
        const answer = await inquirer.prompt([
          {
            type: 'list',
            name: 'certIndex',
            message: 'Select certificate to export:',
            choices: choices,
          },
        ]);
        certIndex = answer.certIndex;
      } catch (error: unknown) {
        if (handleEscInterrupt(error, 'Export cancelled.')) return;
        throw error;
      }

      if (certIndex !== -1) {
        const selectedCert = certChain[certIndex];
        if (!selectedCert) {
          logger.error('Invalid certificate selection.');
          await pause();
          return;
        }

        const subjectCn = (selectedCert.subject.getField('CN')?.value || 'cert').toString();
        const safeName = subjectCn.replace(/[^a-z0-9.-]/gi, '_').toLowerCase();
        const ext = state.fileFormat === 'DER' ? '.der' : '.pem';
        const defaultFilename = `${safeName}${ext}`;

        let filename: string;
        try {
          const answer = await inquirer.prompt([
            {
              type: 'input',
              name: 'filename',
              message: 'Filename (will be saved in ./certs/):',
              default: defaultFilename,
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
          if (handleEscInterrupt(error, 'Export cancelled.')) return;
          throw error;
        }

        const dest = `./certs/${filename}`;

        try {
          const normalizedAllowedDirs = ensureAllowedOutputDirs(allowedDirs);
          const candidatePath = getPathModule(dest).resolve(dest);
          await assertAllowedOutputPath(candidatePath, normalizedAllowedDirs);
          if (state.fileFormat === 'DER') {
            const asn1 = forge.pki.certificateToAsn1(selectedCert);
            const output = Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary');
            writeBinaryFile(dest, output);
          } else {
            const output = forge.pki.certificateToPem(selectedCert);
            writeTextFile(dest, output);
          }

          logger.success(`Saved to ${dest}`);
          await pause();
        } catch (e: unknown) {
          logger.error(`Failed to save file: ${getErrorMessage(e)}`);
          await pause();
        }
      }
    };

    const handlers: Record<string, () => Promise<void>> = {
      toggle_details: handleToggleDetails,
      back: handleBack,
      export: handleExport,
    };

    const handler = handlers[subAction];
    if (handler) {
      await handler();
    }
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Main Interactive Loop
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Handle interactive menu action.
 */
export const handleInteractiveAction = async (
  action: string,
  state: InspectState,
  allowedDirs: string[]
): Promise<{ running: boolean; newState: InspectState }> => {
  type ActionHandler = (s: InspectState) => Promise<InspectState | void> | InspectState | void;

  const actionHandlers: Record<string, ActionHandler> = {
    exit: () => undefined, // Special case handled below
    file_change: (s) => handleFileChange(s),
    key_unload: (s) => ({
      ...s,
      keyPath: undefined,
      nativePrivateKey: undefined,
      keyMatch: undefined,
    }),
    key_load: (s) => handleKeyLoad(s),
    details: async (s) => {
      displayDetails(s);
      await pause();
    },
    dates: async (s) => {
      displayDates(s);
      await pause();
    },
    dn: async (s) => {
      displayDN(s);
      await pause();
    },
    chain: async (s) => {
      await manageChain(s, allowedDirs);
    },
    serial: async (s) => {
      displaySerial(s);
      await pause();
    },
    sans: async (s) => {
      displaySANs(s);
      await pause();
    },
    fingerprints: async (s) => {
      displayFingerprints(s);
      await pause();
    },
    pubkey: async (s) => {
      await managePubKey(s, allowedDirs);
    },
    raw: async (s) => {
      displayRawCertificate(s);
      await pause();
    },
    convert_format: async (s) => {
      await convertFormat(s, allowedDirs);
    },
  };

  if (action === 'exit') {
    return { running: false, newState: state };
  }

  const handler = actionHandlers[action];
  const result = handler ? await handler(state) : undefined;
  const newState = result ?? state;

  return { running: true, newState };
};

/**
 * Run the main interactive inspection loop.
 */
export const runInteractiveLoop = async (
  initialFile: string,
  allowedDirs: string[],
  serialFormat: SerialFormat
): Promise<void> => {
  let state: InspectState = {
    filePath: initialFile,
    fileType: null,
    serialFormat,
    ...(await parseFile(initialFile)),
  };

  let running = true;
  while (running) {
    printHeader(state);

    let action: string;
    try {
      const answer = await inquirer.prompt<ActionAnswer>([
        {
          type: 'list',
          name: 'action',
          message: 'What would you like to do?',
          pageSize: 20,
          choices: [
            { name: '📄 View Full Details', value: 'details' },
            { name: '📅 Check Validity Dates', value: 'dates' },
            { name: '🏷️ View Subject & Issuer', value: 'dn' },
            ...(state.certChain ? [{ name: '🔗 View Certificate Chain', value: 'chain' }] : []),
            { name: '🔢 View Serial Number', value: 'serial' },
            { name: '🌍 View SANs (DNS/IP)', value: 'sans' },
            { name: '🆔 View Fingerprints', value: 'fingerprints' },
            { name: '🔑 View Public Key / Modulus', value: 'pubkey' },
            { name: '📜 View Raw Certificate', value: 'raw' },
            {
              name: state.fileFormat === 'PEM' ? '🔄 Convert to DER' : '🔄 Convert to PEM',
              value: 'convert_format',
            },
            new inquirer.Separator(),
            state.keyPath
              ? { name: '🔓 Unload Private Key', value: 'key_unload' }
              : { name: '🔑 Load/Verify Private Key', value: 'key_load' },
            { name: '🔄 Change File (Certificate/CSR)', value: 'file_change' },
            new inquirer.Separator(),
            { name: '🚪 Exit', value: 'exit' },
          ],
        },
      ]);
      action = answer.action;
    } catch (error: unknown) {
      // Menu avec Exit explicite → silencieux
      if (handleEscInterrupt(error)) {
        running = false;
        continue;
      }
      throw error;
    }

    const result = await handleInteractiveAction(action, state, allowedDirs);
    running = result.running;
    state = result.newState;
  }
};
