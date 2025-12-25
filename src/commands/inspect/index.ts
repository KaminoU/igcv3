/**
 * Inspect command module - Certificate and CSR inspection utilities.
 * @module inspect
 */

// Types
export * from './types';

// Parser
export { formatDN, loadNativePrivateKey, parseFile, parseDNString, verifyKeyMatch } from './parser';

// Display
export {
  displayChainTree,
  displayCliPubKey,
  displayDN,
  displayDates,
  displayDetails,
  displayFingerprints,
  displayPubKey,
  displayRawCertificate,
  displaySANs,
  displaySerial,
  formatDNOneLine,
  formatHexColon,
  formatKeyUsage,
  formatSerialNumber,
  getPublicKeyAlgorithm,
  getSignatureAlgorithmName,
  shortHash,
} from './display';

// Convert
export {
  convertCertToFormat,
  convertCsrToFormat,
  convertFormat,
  convertNativeCertToFormat,
  handleCliConversion,
  pause,
  writeConversionOutput,
} from './convert';

// JSON Output
export {
  buildJsonOutput,
  buildMatchOnlyOutput,
  type BuildJsonOptions,
  type JsonKeyVerification,
  type JsonMatchOnlyOutput,
  type JsonOutput,
} from './json-output';

// Interactive
export {
  handleFileChange,
  handleInteractiveAction,
  handleKeyLoad,
  manageChain,
  managePubKey,
  printHeader,
  runInteractiveLoop,
} from './interactive';
