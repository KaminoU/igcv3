/**
 * Display utilities for certificate and CSR inspection.
 * @module inspect/display
 */

import * as x509 from '@peculiar/x509';
import { X509Certificate } from 'crypto';
import forge from 'node-forge';
import { ChainLink, extractAKI, extractSKI } from '../../lib/chain-validator';
import { alignRows, Status } from '../../utils/formatting';
import { logger } from '../../utils/logger';
import { getCsrExtensions } from './csr-extensions';
import { formatDN, parseDNString } from './parser';
import { ForgeExtension, InspectState, SerialFormat } from './types';

type NonNullFileType = Exclude<InspectState['fileType'], null>;

const out = (message: string): void => {
  logger.output(message);
};

// ─────────────────────────────────────────────────────────────────────────────
// Formatting Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Format short hash for display (first 16 chars).
 */
export const shortHash = (hash: string | null): string => {
  if (!hash) return logger.muted('N/A');
  return hash.substring(0, 16) + '...';
};

/**
 * Format serial number for display.
 */
export const formatSerialNumber = (serial: string, format: SerialFormat = 'hex'): string => {
  if (format === 'hex') return serial;
  return (
    serial
      .toUpperCase()
      .match(/.{1,2}/g)
      ?.join(':') || serial
  );
};

/**
 * Format DN (Distinguished Name) on a single line.
 */
export const formatDNOneLine = (dn: string): string => {
  return dn.replace(/\n/g, ', ');
};

/** Mapping from asymmetric key type to algorithm name */
const KEY_TYPE_TO_ALGO: Record<string, string> = {
  rsa: 'rsaEncryption',
  ec: 'id-ecPublicKey (ECDSA)',
  ed25519: 'ED25519',
  ed448: 'ED448',
};

/** Mapping from signature OID to human-readable algorithm name */
const SIGNATURE_OID_TO_NAME: Record<string, string> = {
  '1.2.840.113549.1.1.5': 'sha1WithRSAEncryption',
  '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
  '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption',
  '1.2.840.113549.1.1.13': 'sha512WithRSAEncryption',
  '1.2.840.113549.1.1.14': 'sha224WithRSAEncryption',
  '1.2.840.10045.4.1': 'ecdsa-with-SHA1',
  '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256',
  '1.2.840.10045.4.3.3': 'ecdsa-with-SHA384',
  '1.2.840.10045.4.3.4': 'ecdsa-with-SHA512',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448',
};

/**
 * Get signature algorithm name from OID.
 */
export const getSignatureAlgorithmName = (oid: string | null | undefined): string => {
  if (!oid) return 'Unknown';
  return SIGNATURE_OID_TO_NAME[oid] || oid;
};

const getRsaModulusHex = (key: forge.pki.rsa.PublicKey): string => {
  return key.n.toString(16);
};

/**
 * Get public key algorithm from certificate.
 */
export const getPublicKeyAlgorithm = (cert: X509Certificate): string => {
  const keyType = cert.publicKey.asymmetricKeyType;
  return (keyType && KEY_TYPE_TO_ALGO[keyType]) || keyType || 'Unknown';
};

/** Type guard for EcKeyAlgorithm */
const hasNamedCurve = (algo: KeyAlgorithm): algo is EcKeyAlgorithm => {
  return 'namedCurve' in algo && typeof (algo as EcKeyAlgorithm).namedCurve === 'string';
};

/** Mapping from CSR algorithm name to display name */
const CSR_ALGO_TO_DISPLAY: Record<string, string | ((algo: KeyAlgorithm) => string)> = {
  'RSASSA-PKCS1-v1_5': 'rsaEncryption',
  'RSA-PSS': 'rsaEncryption',
  ECDSA: (algo) => `id-ecPublicKey (${hasNamedCurve(algo) ? algo.namedCurve : 'ECDSA'})`,
  Ed25519: 'ED25519',
  Ed448: 'ED448',
};

/**
 * Get public key algorithm from native CSR.
 */
export const getNativeCsrAlgorithm = (csr: x509.Pkcs10CertificateRequest): string => {
  const algo = csr.publicKey.algorithm;
  const mapping = CSR_ALGO_TO_DISPLAY[algo.name];
  if (typeof mapping === 'function') return mapping(algo);
  return mapping || algo.name || 'Unknown';
};

/**
 * Format key usage OIDs to human-readable names.
 */
export const formatKeyUsage = (keyUsage: string[]): string => {
  const oidMap: Record<string, string> = {
    '1.3.6.1.5.5.7.3.1': 'TLS Web Server Authentication',
    '1.3.6.1.5.5.7.3.2': 'TLS Web Client Authentication',
    '2.5.29.15': 'Digital Signature',
    '2.5.29.37': 'Extended Key Usage',
  };
  return keyUsage.map((oid) => oidMap[oid] || oid).join(', ');
};

/**
 * Format hex string with colons.
 */
export const formatHexColon = (hex: string): string => {
  return (
    hex
      .toUpperCase()
      .match(/.{1,2}/g)
      ?.join(':') || hex
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Certificate Display
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Display basic certificate/CSR details.
 */
export const displayDetails = (state: InspectState): void => {
  const handlers: Partial<Record<NonNullFileType, (s: InspectState) => void>> = {
    cert: (s) => {
      if (!s.certObj) return;
      out(logger.label('Subject:'));
      out(formatDN(s.certObj.subject.attributes));
      out(logger.label('\nIssuer:'));
      out(formatDN(s.certObj.issuer.attributes));
      out(logger.label('\nValidity:'));
      out(`  Not Before: ${s.certObj.validity.notBefore}`);
      out(`  Not After:  ${s.certObj.validity.notAfter}`);
    },
    csr: (s) => {
      if (!s.csrObj) return;
      out(logger.label('Subject:'));
      out(formatDN(s.csrObj.subject.attributes));
      // Display RSA key info
      // Note: Forge only parses RSA CSRs; ECDSA/Ed25519 CSRs use the 'native-csr' path
      const rsaKey = s.csrObj.publicKey as forge.pki.rsa.PublicKey;
      const keyBits = rsaKey.n?.bitLength?.() ?? 0;
      const algoInfo = keyBits > 0 ? `RSA (${keyBits} bits)` : 'RSA';
      out(logger.label('\nPublic Key:'));
      out(`  Algorithm: ${algoInfo}`);
      // Display signature algorithm
      const sigAlgo = getSignatureAlgorithmName(s.csrObj.signatureOid);
      out(logger.label('\nSignature Algorithm:'));
      out(`  ${sigAlgo}`);
    },
    'native-csr': (s) => {
      if (!s.nativeCsr) return;
      out(logger.label('Subject:'));
      out(formatDN(parseDNString(s.nativeCsr.subject)));
      out(logger.label('\nPublic Key:'));
      out(`  Algorithm: ${getNativeCsrAlgorithm(s.nativeCsr)}`);
      // Display signature algorithm
      out(logger.label('\nSignature Algorithm:'));
      out(`  ${s.nativeCsr.signatureAlgorithm.name || 'Unknown'}`);
    },
    'native-cert': (s) => {
      if (!s.nativeCert) return;
      const cert = s.nativeCert;
      out(logger.label('Subject:'));
      out(formatDN(parseDNString(cert.subject)));
      out(logger.label('\nIssuer:'));
      out(formatDN(parseDNString(cert.issuer)));
      out(logger.label('\nValidity:'));
      out(`  Not Before: ${cert.validFrom}`);
      out(`  Not After:  ${cert.validTo}`);
      out(logger.label('\nPublic Key:'));
      out(`  Algorithm: ${getPublicKeyAlgorithm(cert)}`);
      if (cert.subjectAltName) {
        out(logger.label('\nSubject Alt Names:'));
        out(`  ${cert.subjectAltName}`);
      }
    },
  };

  if (!state.fileType) return;
  handlers[state.fileType]?.(state);
};

/**
 * Format validity status for display.
 * @param notBefore - Certificate validity start date
 * @param notAfter - Certificate validity end date
 * @returns Formatted rows for display
 */
const formatValidityStatus = (notBefore: Date, notAfter: Date): string => {
  const now = new Date();
  const isValid = now >= notBefore && now <= notAfter;

  return alignRows([
    { label: 'Not Before', value: notBefore.toISOString() },
    { label: 'Not After', value: notAfter.toISOString() },
    {
      label: 'Status',
      value: isValid ? Status.success('Valid') : Status.error('Expired or Not Yet Valid'),
    },
  ]);
};

/**
 * Display certificate validity dates.
 */
export const displayDates = (state: InspectState): void => {
  const handlers: Partial<Record<NonNullFileType, (s: InspectState) => void>> = {
    cert: (s) => {
      if (!s.certObj) return;
      const { notBefore, notAfter } = s.certObj.validity;
      out(formatValidityStatus(notBefore, notAfter));
    },
    'native-cert': (s) => {
      if (!s.nativeCert) return;
      const notBefore = new Date(s.nativeCert.validFrom);
      const notAfter = new Date(s.nativeCert.validTo);
      out(formatValidityStatus(notBefore, notAfter));
    },
  };

  if (!state.fileType) return;
  const handler = handlers[state.fileType];
  if (handler) {
    handler(state);
    return;
  }
  out(logger.notice('Dates are only available for Certificates, not CSRs.'));
};

/**
 * Display Distinguished Name (Subject/Issuer).
 */
export const displayDN = (state: InspectState): void => {
  const handlers: Record<NonNullFileType, (s: InspectState) => void> = {
    cert: (s) => {
      if (!s.certObj) return;
      out(logger.label('Subject:'));
      out(formatDN(s.certObj.subject.attributes));
      out(logger.label('\nIssuer:'));
      out(formatDN(s.certObj.issuer.attributes));
    },
    csr: (s) => {
      if (!s.csrObj) return;
      out(logger.label('Subject:'));
      out(formatDN(s.csrObj.subject.attributes));
    },
    'native-csr': (s) => {
      if (!s.nativeCsr) return;
      out(logger.label('Subject:'));
      out(formatDN(parseDNString(s.nativeCsr.subject)));
    },
    'native-cert': (s) => {
      if (!s.nativeCert) return;
      out(logger.label('Subject:'));
      out(formatDN(parseDNString(s.nativeCert.subject)));
      out(logger.label('\nIssuer:'));
      out(formatDN(parseDNString(s.nativeCert.issuer)));
    },
  };

  if (!state.fileType) return;
  handlers[state.fileType](state);
};

/**
 * Display Subject Alternative Names.
 */
export const displaySANs = (state: InspectState): void => {
  const handlers: Partial<Record<NonNullFileType, (s: InspectState) => void>> = {
    'native-cert': (s) => {
      if (!s.nativeCert) return;
      const sanStr = s.nativeCert.subjectAltName;
      if (sanStr) {
        out(logger.label('Subject Alternative Names:'));
        // Format: "DNS:www.example.com, DNS:example.com, IP Address:1.2.3.4"
        const entries = sanStr.split(', ');
        const rows = entries.map((entry) => {
          const [type, ...valueParts] = entry.split(':');
          return {
            label: type?.trim() ?? 'Unknown',
            value: valueParts.join(':').trim(),
          };
        });
        out(alignRows(rows));
      } else {
        out(logger.notice('No Subject Alternative Names found.'));
      }
    },
    'native-csr': (s) => {
      if (!s.nativeCsr) return;
      const sanExt = s.nativeCsr.extensions?.find((e) => e.type === '2.5.29.17');
      if (sanExt) {
        out(logger.label('Subject Alternative Names:'));
        out(logger.muted('  (embedded in CSR extensions)'));
      } else {
        out(logger.notice('No Subject Alternative Names found.'));
      }
    },
    cert: (s) => {
      if (!s.certObj) return;
      const extensions = s.certObj.extensions as ForgeExtension[];
      const sanExt = extensions.find((e) => e.name === 'subjectAltName' || e.id === '2.5.29.17');
      if (sanExt && sanExt.altNames) {
        out(logger.label('Subject Alternative Names:'));
        const rows = sanExt.altNames.map((san) => ({
          label: san.type === 2 ? 'DNS' : san.type === 7 ? 'IP' : 'Other',
          value: san.value,
        }));
        out(alignRows(rows));
      } else {
        out(logger.notice('No Subject Alternative Names found.'));
      }
    },
    csr: (s) => {
      if (!s.csrObj) return;
      const extensions = getCsrExtensions(s.csrObj);
      const sanExt = extensions.find((e) => e.name === 'subjectAltName' || e.id === '2.5.29.17');
      if (sanExt && sanExt.altNames) {
        out(logger.label('Subject Alternative Names:'));
        const rows = sanExt.altNames.map((san) => ({
          label: san.type === 2 ? 'DNS' : san.type === 7 ? 'IP' : 'Other',
          value: san.value,
        }));
        out(alignRows(rows));
      } else {
        out(logger.notice('No Subject Alternative Names found.'));
      }
    },
  };

  if (!state.fileType) return;
  handlers[state.fileType]?.(state);
};

/**
 * Display certificate fingerprints.
 */
export const displayFingerprints = (state: InspectState): void => {
  const handlers: Partial<Record<NonNullFileType, (s: InspectState) => void>> = {
    cert: (s) => {
      if (!s.certObj) return;
      const der = forge.asn1.toDer(forge.pki.certificateToAsn1(s.certObj)).getBytes();
      const md = forge.md.sha1.create();
      md.update(der);
      const sha1 = md.digest().toHex();
      const md256 = forge.md.sha256.create();
      md256.update(der);
      const sha256 = md256.digest().toHex();
      out(
        alignRows([
          { label: 'SHA1', value: sha1 },
          { label: 'SHA256', value: sha256 },
        ])
      );
    },
    'native-cert': (s) => {
      if (!s.nativeCert) return;
      const cert = s.nativeCert;
      const sha1 = cert.fingerprint.replace(/:/g, '').toLowerCase();
      const sha256 = cert.fingerprint256.replace(/:/g, '').toLowerCase();
      out(
        alignRows([
          { label: 'SHA1', value: sha1 },
          { label: 'SHA256', value: sha256 },
        ])
      );
    },
  };

  if (!state.fileType) return;
  const handler = handlers[state.fileType];
  if (handler) {
    handler(state);
    return;
  }
  out(logger.notice('Fingerprints are usually for Certificates, not CSRs.'));
};

/**
 * Display certificate serial number.
 */
export const displaySerial = (state: InspectState): void => {
  const format = state.serialFormat ?? 'hex';
  const handlers: Partial<Record<NonNullFileType, (s: InspectState) => void>> = {
    cert: (s) => {
      if (!s.certObj) return;
      out(logger.label('Serial Number:'));
      out(`  ${formatSerialNumber(s.certObj.serialNumber, format)}`);
    },
    'native-cert': (s) => {
      if (!s.nativeCert) return;
      out(logger.label('Serial Number:'));
      out(`  ${formatSerialNumber(s.nativeCert.serialNumber, format)}`);
    },
  };

  if (!state.fileType) return;
  handlers[state.fileType]?.(state);
};

/**
 * Display raw certificate dump (openssl x509 -text style).
 */
export const displayRawCertificate = (state: InspectState): void => {
  if (state.fileType === 'csr' || state.fileType === 'native-csr') {
    out(logger.notice('Raw dump is only available for certificates, not CSRs.'));
    return;
  }

  const cert = resolveRawCertificate(state);
  if (!cert) {
    out(logger.notice('No certificate loaded to display.'));
    return;
  }

  outputRawCertificateDetails(cert, state);
};

const resolveRawCertificate = (state: InspectState): X509Certificate | null => {
  if (state.nativeCert) return state.nativeCert;
  if (!state.certObj) return null;
  try {
    const pem = forge.pki.certificateToPem(state.certObj);
    return new X509Certificate(pem);
  } catch {
    out(logger.style('Failed to parse certificate for raw display.', { color: 'red' }));
    return null;
  }
};

const outputKeyUsage = (cert: X509Certificate): void => {
  if (!cert.keyUsage || cert.keyUsage.length === 0) return;
  out('            X509v3 Key Usage: critical');
  out(`                ${formatKeyUsage(cert.keyUsage)}`);
};

const outputBasicConstraints = (cert: X509Certificate): void => {
  out('            X509v3 Basic Constraints: critical');
  out(`                CA:${cert.ca ? 'TRUE' : 'FALSE'}`);
};

const outputKeyIdentifiers = (state: InspectState): void => {
  const ski = state.certObj ? extractSKI(state.certObj) : null;
  if (ski) {
    out('            X509v3 Subject Key Identifier:');
    out(`                ${formatHexColon(ski)}`);
  }

  const aki = state.certObj ? extractAKI(state.certObj) : null;
  if (aki) {
    out('            X509v3 Authority Key Identifier:');
    out(`                ${formatHexColon(aki)}`);
  }
};

const outputInfoAccess = (cert: X509Certificate): void => {
  if (!cert.infoAccess) return;
  out('            Authority Information Access:');
  out(`                ${cert.infoAccess.replace(/\n/g, '\n                ')}`);
};

const outputSubjectAltName = (cert: X509Certificate): void => {
  if (!cert.subjectAltName) return;
  out('            X509v3 Subject Alternative Name:');
  out(`                ${cert.subjectAltName}`);
};

const outputRawCertificateDetails = (cert: X509Certificate, state: InspectState): void => {
  out('Certificate:');
  out('    Data:');
  out('        Version: 3 (0x2)');
  out(
    `        Serial Number: ${formatSerialNumber(cert.serialNumber, state.serialFormat ?? 'hex')}`
  );
  out('        Signature Algorithm: (see below)');
  out(`        Issuer: ${formatDNOneLine(cert.issuer)}`);
  out('        Validity');
  out(`            Not Before: ${cert.validFrom}`);
  out(`            Not After : ${cert.validTo}`);
  out(`        Subject: ${formatDNOneLine(cert.subject)}`);
  out('        Subject Public Key Info:');
  out(`            Public Key Algorithm: ${getPublicKeyAlgorithm(cert)}`);

  out('        X509v3 extensions:');
  outputKeyUsage(cert);
  outputBasicConstraints(cert);
  outputKeyIdentifiers(state);
  outputInfoAccess(cert);
  outputSubjectAltName(cert);

  out('');
  out(`    Fingerprint (SHA-256): ${cert.fingerprint256}`);
  out(`    Fingerprint (SHA-1):   ${cert.fingerprint}`);
};

// ─────────────────────────────────────────────────────────────────────────────
// Public Key Display
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Display a short summary of the public key (for --modulus option).
 */
export const displayPubKey = (state: InspectState): void => {
  const handlers: Partial<Record<NonNullFileType, (s: InspectState) => boolean | void>> = {
    'native-cert': (s) => {
      if (!s.nativeCert) return;
      const cert = s.nativeCert;
      const keyType = cert.publicKey.asymmetricKeyType;
      out(logger.label('\nPublic Key:'));
      out(
        alignRows([
          { label: 'Algorithm', value: getPublicKeyAlgorithm(cert) },
          {
            label: 'Note',
            value: logger.muted(`ECC/${keyType?.toUpperCase()} keys use curve points, not modulus`),
          },
        ])
      );
      return true;
    },
    'native-csr': (s) => {
      if (!s.nativeCsr) return;
      out(logger.label('\nPublic Key:'));
      out(
        alignRows([
          { label: 'Algorithm', value: getNativeCsrAlgorithm(s.nativeCsr) },
          {
            label: 'Note',
            value: logger.muted('ECC keys use curve points, not modulus'),
          },
        ])
      );
      return true;
    },
  };

  if (state.fileType) {
    const handled = handlers[state.fileType]?.(state);
    if (handled) return;
  }

  let key: forge.pki.PublicKey | undefined;
  if (state.fileType === 'cert') key = state.certObj?.publicKey;
  if (state.fileType === 'csr') key = state.csrObj?.publicKey || undefined;

  if (!key) return;

  const rsaKey = key as forge.pki.rsa.PublicKey;
  const modulus = getRsaModulusHex(rsaKey);

  out(logger.label('\nPublic Key:'));
  out(
    alignRows([
      { label: 'Algorithm', value: 'RSA' },
      { label: 'Length', value: `${rsaKey.n.bitLength()} bits` },
      { label: 'Modulus', value: `${modulus.substring(0, 64)}...` },
    ])
  );
};

/**
 * Display full public key details including PEM (for --pubkey option).
 */
export const displayCliPubKey = (state: InspectState): void => {
  const handlers: Partial<Record<NonNullFileType, (s: InspectState) => boolean | void>> = {
    'native-cert': (s) => {
      if (!s.nativeCert) return;
      const cert = s.nativeCert;
      const keyType = cert.publicKey.asymmetricKeyType;

      out(logger.label('\nPublic Key Details:'));
      out(
        alignRows([
          { label: 'Algorithm', value: getPublicKeyAlgorithm(cert) },
          { label: 'Type', value: keyType?.toUpperCase() || 'Unknown' },
        ])
      );
      out(logger.muted('\nNote: ECC/Ed25519 keys use curve points instead of modulus.'));
      out(logger.muted('Use `openssl ec -in <key.pem> -text -noout` for detailed curve info.'));
      return true;
    },
    'native-csr': (s) => {
      if (!s.nativeCsr) return;
      out(logger.label('\nPublic Key Details:'));
      out(alignRows([{ label: 'Algorithm', value: getNativeCsrAlgorithm(s.nativeCsr) }]));
      out(logger.muted('\nNote: ECC/Ed25519 keys use curve points instead of modulus.'));
      return true;
    },
  };

  if (state.fileType) {
    const handled = handlers[state.fileType]?.(state);
    if (handled) return;
  }

  let key: forge.pki.PublicKey | undefined;
  if (state.fileType === 'cert') key = state.certObj?.publicKey;
  if (state.fileType === 'csr') key = state.csrObj?.publicKey || undefined;

  if (!key) return;

  const rsaKey = key as forge.pki.rsa.PublicKey;
  const modulus = getRsaModulusHex(rsaKey);

  const asn1 = forge.pki.publicKeyToAsn1(rsaKey);
  const der = forge.asn1.toDer(asn1).getBytes();
  const md = forge.md.sha256.create();
  md.update(der);
  const fingerprint = md.digest().toHex();

  const pem = forge.pki.publicKeyToPem(rsaKey);

  out(logger.label('\nPublic Key Details:'));
  out(
    alignRows([
      { label: 'Algorithm', value: 'RSA' },
      { label: 'Length', value: `${rsaKey.n.bitLength()} bits` },
      { label: 'SHA256', value: fingerprint },
    ])
  );

  out(logger.label('\nModulus:'));
  const formattedModulus = modulus.match(/.{1,64}/g)?.join('\n') ?? modulus;
  out(formattedModulus);

  out(logger.label('\nPublic Key (PEM):'));
  out(pem.trim());
};

// ─────────────────────────────────────────────────────────────────────────────
// Chain Display
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Display certificate chain tree.
 */
export const displayChainTree = (
  chainLinks: ChainLink[],
  allValid: boolean,
  showDetails: boolean
): void => {
  out(logger.heading('🔗 Certificate Chain Tree'));
  out(logger.muted('----------------------------------------'));

  chainLinks.forEach((link, index) => {
    const isRoot = index === chainLinks.length - 1;
    const isLeaf = index === 0;

    const prefix = isLeaf ? '' : '  '.repeat(index - 1) + '  └─ ';

    let icon = '📄';
    if (!isLeaf) icon = '🔒';
    if (isRoot && chainLinks.length > 1) icon = '🛡️ ';

    const subjectCn = link.cert.subject.getField('CN')?.value || 'Unknown';
    const issuerCn = link.cert.issuer.getField('CN')?.value || 'Unknown';

    const line = `${prefix}${icon} ${logger.style(subjectCn as string, { color: 'yellow' })} ${logger.muted(
      `(Issued by ${issuerCn})`
    )}`;
    out(line);

    if (showDetails) {
      const detailPrefix = isLeaf ? '   ' : '  '.repeat(index) + '   ';
      out(`${detailPrefix}${logger.muted('SKI:')} ${shortHash(link.ski)}`);

      if (!isRoot) {
        const nextLink = chainLinks[index + 1];
        const akiMatches = link.aki && nextLink && link.aki === nextLink.ski;

        if (link.aki) {
          const akiStatus = akiMatches
            ? logger.style('✓', { color: 'green' })
            : link.validationError
              ? logger.style('✗', { color: 'red' })
              : logger.style('?', { color: 'yellow' });
          out(`${detailPrefix}${logger.muted('AKI:')} ${shortHash(link.aki)} ${akiStatus}`);
        } else {
          out(`${detailPrefix}${logger.muted('AKI:')} ${logger.muted('N/A')}`);
        }
      }
    }
  });

  out(logger.muted('----------------------------------------'));

  if (allValid) {
    out(Status.success('Chain validation: OK (AKI/SKI verified)'));
  } else {
    const errors = chainLinks.filter((l) => !l.isValid);
    out(Status.error(`Chain validation: FAILED (${errors.length} error(s))`));
    errors.forEach((e) => {
      const cn = e.cert.subject.getField('CN')?.value || 'Unknown';
      out(logger.style(`   - ${cn}: ${e.validationError}`, { color: 'red' }));
    });
  }
  out('');
};
