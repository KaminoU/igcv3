/**
 * File parsing and key verification utilities for inspect command.
 * @module inspect/parser
 */

import * as x509 from '@peculiar/x509';
import { createPrivateKey, createPublicKey, KeyObject, X509Certificate } from 'crypto';
import forge from 'node-forge';
import { getErrorMessage } from '../../utils/errors';
import { fileExists, readBinaryFile, readTextFile } from '../../utils/file';
import { alignRows } from '../../utils/formatting';
import { logger } from '../../utils/logger';
import { DNAttribute, InspectState } from './types';

// ─────────────────────────────────────────────────────────────────────────────
// DN Formatting
// ─────────────────────────────────────────────────────────────────────────────

/** Mapping from DN short names to long names */
const DN_SHORT_TO_LONG: Record<string, string> = {
  CN: 'commonName',
  C: 'countryName',
  ST: 'stateOrProvinceName',
  L: 'localityName',
  O: 'organizationName',
  OU: 'organizationalUnitName',
  E: 'emailAddress',
  emailAddress: 'emailAddress',
};

/**
 * Parse a DN string (e.g., "C=FR, ST=Ile-de-France, CN=example.com")
 * into an array of DNAttribute objects for formatDN.
 */
export const parseDNString = (dnString: string): DNAttribute[] => {
  const attributes: DNAttribute[] = [];

  // Split by comma, but handle escaped commas and values with commas
  // DN format: "C=FR, ST=Ile-de-France, L=Paris, O=My Company, OU=Unit, CN=example.com"
  const parts = dnString.split(/,\s*(?=[A-Z]+=)/);

  for (const part of parts) {
    const match = part.match(/^([A-Za-z]+)=(.*)$/);
    if (match && match[1] && match[2] !== undefined) {
      const shortName = match[1];
      const value = match[2];
      const longName = DN_SHORT_TO_LONG[shortName] || shortName;
      attributes.push({
        shortName,
        name: longName,
        value: value.trim(),
      });
    }
  }

  return attributes;
};

/**
 * Format Distinguished Name attributes for display.
 */
export const formatDN = (attributes: DNAttribute[]): string => {
  const items = attributes.map((a) => {
    const short = (a.shortName || a.name || '').toUpperCase();
    let long = a.name || '';

    // Prettify long name (camelCase to Title Case)
    if (long) {
      long = long.replace(/([a-z])([A-Z])/g, '$1 $2');
      long = long.charAt(0).toUpperCase() + long.slice(1);
    }

    // If short name is basically the same as long name (just caps), don't show long
    if (short === long.toUpperCase().replace(/\s/g, '')) long = '';

    let labelRaw = short;
    let labelFormatted = logger.style(short, { color: 'cyan' });

    if (long) {
      labelRaw = `${long} [${short}]`;
      labelFormatted = `${logger.muted(long)} [${logger.style(short, { color: 'cyan' })}]`;
    }

    const value = typeof a.value === 'string' ? a.value : String(a.value ?? '');
    return { label: labelRaw, formattedLabel: labelFormatted, value };
  });

  return alignRows(items);
};

// ─────────────────────────────────────────────────────────────────────────────
// File Parsing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse a certificate or CSR file and return the inspection state.
 * Supports PEM and DER formats, with fallback to native crypto for ECDSA/Ed25519.
 */
export const parseFile = async (filePath: string): Promise<Partial<InspectState>> => {
  if (!fileExists(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const contentBuffer = readBinaryFile(filePath);
  const contentStr = contentBuffer.toString('utf8');
  const isPem = contentStr.includes('-----BEGIN');

  type ParseContext = {
    filePath: string;
    contentBuffer: Buffer;
    contentStr: string;
    isPem: boolean;
  };

  type ParseAttempt = (ctx: ParseContext) => Partial<InspectState> | null;

  const tryPemCsr: ParseAttempt = (ctx) => {
    if (!ctx.isPem || !ctx.contentStr.includes('CERTIFICATE REQUEST')) {
      return null;
    }

    try {
      return {
        fileType: 'csr',
        fileFormat: 'PEM',
        csrObj: forge.pki.certificationRequestFromPem(ctx.contentStr),
        filePath: ctx.filePath,
      };
    } catch {
      // Forge failed (likely ECDSA/Ed25519) - fallback to @peculiar/x509
      return {
        fileType: 'native-csr',
        fileFormat: 'PEM',
        nativeCsr: new x509.Pkcs10CertificateRequest(ctx.contentStr),
        filePath: ctx.filePath,
      };
    }
  };

  const tryPemCert: ParseAttempt = (ctx) => {
    if (!ctx.isPem || !ctx.contentStr.includes('CERTIFICATE')) {
      return null;
    }

    try {
      const certs: forge.pki.Certificate[] = [];
      let certObj: forge.pki.Certificate | undefined;

      // Check for multiple certificates (Bundle)
      const certBlocks = ctx.contentStr.match(
        /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g
      );

      if (certBlocks && certBlocks.length > 1) {
        certBlocks.forEach((block) => {
          try {
            certs.push(forge.pki.certificateFromPem(block));
          } catch {
            // Ignore invalid blocks (e.g., ECDSA certs that forge can't parse)
          }
        });
      }

      // If we found multiple certs, use the first one as main certObj
      if (certs.length > 0) {
        certObj = certs[0];
      } else {
        // Fallback to single parse (standard case)
        certObj = forge.pki.certificateFromPem(ctx.contentStr);
        certs.push(certObj);
      }

      return {
        fileType: 'cert',
        fileFormat: 'PEM',
        certObj: certObj,
        certChain: certs,
        filePath: ctx.filePath,
      };
    } catch {
      // Forge failed (likely ECDSA/Ed25519) - fallback to native crypto
      return {
        fileType: 'native-cert',
        fileFormat: 'PEM',
        nativeCert: new X509Certificate(ctx.contentBuffer),
        filePath: ctx.filePath,
      };
    }
  };

  const tryDer: ParseAttempt = (ctx) => {
    try {
      const asn1 = forge.asn1.fromDer(
        forge.util.createBuffer(ctx.contentBuffer.toString('binary'))
      );
      try {
        return {
          fileType: 'csr',
          fileFormat: 'DER',
          csrObj: forge.pki.certificationRequestFromAsn1(asn1),
          filePath: ctx.filePath,
        };
      } catch {
        try {
          const cert = forge.pki.certificateFromAsn1(asn1);
          return {
            fileType: 'cert',
            fileFormat: 'DER',
            certObj: cert,
            certChain: [cert],
            filePath: ctx.filePath,
          };
        } catch {
          return null;
        }
      }
    } catch {
      return null;
    }
  };

  const tryNativeCert: ParseAttempt = (ctx) => {
    return {
      fileType: 'native-cert',
      fileFormat: ctx.isPem ? 'PEM' : 'DER',
      nativeCert: new X509Certificate(ctx.contentBuffer),
      filePath: ctx.filePath,
    };
  };

  try {
    const ctx: ParseContext = { filePath, contentBuffer, contentStr, isPem };
    const attempts: ParseAttempt[] = [tryPemCsr, tryPemCert, tryDer, tryNativeCert];

    for (const attempt of attempts) {
      const result = attempt(ctx);
      if (result) {
        return result;
      }
    }
  } catch {
    throw new Error(`Failed to parse file: ${filePath}`);
  }

  throw new Error(`Failed to parse file: ${filePath}`);
};

// ─────────────────────────────────────────────────────────────────────────────
// Key Verification (Universal - RSA, ECDSA, Ed25519)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Load a private key from file using Node.js native crypto.
 * Supports RSA, ECDSA (P-256, P-384, P-521), and Ed25519/Ed448.
 */
export const loadNativePrivateKey = (keyPath: string): KeyObject => {
  if (!fileExists(keyPath)) {
    throw new Error(`Private key file not found: ${keyPath}`);
  }
  const keyPem = readTextFile(keyPath);
  return createPrivateKey(keyPem);
};

/**
 * Extract public key from certificate or CSR in DER format.
 * Works universally for all key types (RSA, ECDSA, Ed25519).
 */
const extractPublicKeyDer = (state: InspectState): Buffer | null => {
  try {
    // Native cert - direct access to public key
    if (state.nativeCert) {
      return state.nativeCert.publicKey.export({ type: 'spki', format: 'der' });
    }

    // Native CSR - extract SPKI from @peculiar/x509 publicKey.rawData
    if (state.nativeCsr) {
      return Buffer.from(state.nativeCsr.publicKey.rawData);
    }

    // Forge cert - convert to native first
    if (state.certObj) {
      const pem = forge.pki.certificateToPem(state.certObj);
      const nativeCert = new X509Certificate(pem);
      return nativeCert.publicKey.export({ type: 'spki', format: 'der' });
    }

    // Forge CSR - use @peculiar/x509 for universal key type support
    // (forge.pki.publicKeyToPem only works for RSA)
    if (state.csrObj) {
      const csrPem = forge.pki.certificationRequestToPem(state.csrObj);
      const nativeCsr = new x509.Pkcs10CertificateRequest(csrPem);
      return Buffer.from(nativeCsr.publicKey.rawData);
    }

    return null;
  } catch {
    return null;
  }
};

/**
 * Verify if a private key matches the certificate or CSR.
 * Uses Node.js native crypto for universal algorithm support (RSA, ECDSA, Ed25519).
 * Compares public keys derived from both the private key and cert/CSR in DER format.
 */
export const verifyKeyMatch = (state: InspectState): boolean => {
  if (!state.nativePrivateKey) return false;

  try {
    // Derive public key from private key
    const derivedPubKey = createPublicKey(state.nativePrivateKey);
    const derivedPubKeyDer = derivedPubKey.export({ type: 'spki', format: 'der' });

    // Extract public key from cert/CSR
    const certPubKeyDer = extractPublicKeyDer(state);
    if (!certPubKeyDer) return false;

    // Compare DER-encoded public keys (byte-for-byte comparison)
    return Buffer.compare(derivedPubKeyDer, certPubKeyDer) === 0;
  } catch (e: unknown) {
    logger.debug(`Key verification failed: ${getErrorMessage(e)}`);
    return false;
  }
};
