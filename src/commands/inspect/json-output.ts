/**
 * JSON output utilities for inspect command.
 * @module inspect/json-output
 */

import * as x509 from '@peculiar/x509';
import { X509Certificate } from 'crypto';
import forge from 'node-forge';
import { extractAKI, extractSKI, validateChain } from '../../lib/chain-validator';
import { getCsrExtensions } from './csr-extensions';
import { DNAttribute, InspectState } from './types';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface JsonSubject {
  cn?: string;
  o?: string;
  ou?: string | string[];
  c?: string;
  st?: string;
  l?: string;
  email?: string;
  raw: string;
}

export interface JsonValidity {
  notBefore: string;
  notAfter: string;
  isValid: boolean;
  daysRemaining: number;
}

export interface JsonPublicKey {
  algorithm: string;
  size?: number;
  curve?: string;
}

export interface JsonFingerprints {
  sha1: string;
  sha256: string;
}

export interface JsonExtensions {
  subjectAltNames?: string[];
  keyUsage?: string[];
  extKeyUsage?: string[];
  basicConstraints?: {
    isCA: boolean;
    pathLength?: number;
  };
}

export interface JsonKeyVerification {
  keyPath: string;
  match: boolean;
}

export interface JsonChainLink {
  index: number;
  subject: string;
  issuer: string;
  ski: string | null;
  aki: string | null;
  isCA: boolean;
  valid: boolean;
}

export interface JsonCertificateOutput {
  type: 'certificate';
  version: number;
  serialNumber: string;
  subject: JsonSubject;
  issuer: JsonSubject;
  validity: JsonValidity;
  publicKey: JsonPublicKey;
  fingerprints: JsonFingerprints;
  extensions?: JsonExtensions;
  ski?: string | null;
  aki?: string | null;
  isCA?: boolean;
  chain?: JsonChainLink[];
  chainValid?: boolean;
  keyVerification?: JsonKeyVerification;
}

export interface JsonCsrOutput {
  type: 'csr';
  subject: JsonSubject;
  publicKey: JsonPublicKey;
  extensions?: JsonExtensions;
  keyVerification?: JsonKeyVerification;
}

export interface JsonMatchOnlyOutput {
  match: boolean;
}

export type JsonOutput = JsonCertificateOutput | JsonCsrOutput;

/** Options for building JSON output */
export interface BuildJsonOptions {
  /** Key verification result (if --key was used) */
  keyVerification?: JsonKeyVerification;
  /** Force include chain even without --chain flag (auto-detect bundle) */
  autoIncludeChain?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper Functions
// ─────────────────────────────────────────────────────────────────────────────

/** Mapping from DN attribute names to JSON subject keys */
const DN_ATTR_MAP: Record<string, keyof JsonSubject> = {
  cn: 'cn',
  commonname: 'cn',
  o: 'o',
  organizationname: 'o',
  c: 'c',
  countryname: 'c',
  st: 'st',
  stateorprovincename: 'st',
  l: 'l',
  localityname: 'l',
  emailaddress: 'email',
  email: 'email',
};

/** Mapping from SAN type numbers to prefix strings */
const SAN_TYPE_MAP: Record<number, string> = {
  1: 'EMAIL',
  2: 'DNS',
  6: 'URI',
  7: 'IP',
};

/**
 * Safely convert DN attribute value to string.
 */
const dnValueToString = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  return String(value);
};

/**
 * Convert DN attributes to JSON subject object.
 */
const dnAttributesToJson = (attributes: DNAttribute[]): JsonSubject => {
  const subject: JsonSubject = { raw: '' };
  const rawParts: string[] = [];
  const ouValues: string[] = [];

  for (const attr of attributes) {
    const value = dnValueToString(attr.value);
    const name = (attr.shortName || attr.name || '').toLowerCase();
    rawParts.push(`${name.toUpperCase()}=${value}`);

    // Handle OU separately (can have multiple values)
    if (name === 'ou' || name === 'organizationalunitname') {
      ouValues.push(value);
      continue;
    }

    // Map other attributes
    const key = DN_ATTR_MAP[name];
    if (key && key !== 'raw' && key !== 'ou') {
      subject[key] = value;
    }
  }

  if (ouValues.length === 1) {
    subject.ou = ouValues[0];
  } else if (ouValues.length > 1) {
    subject.ou = ouValues;
  }

  subject.raw = rawParts.join(', ');
  return subject;
};

/**
 * Parse DN string to JSON subject object.
 */
const dnStringToJson = (dn: string): JsonSubject => {
  const subject: JsonSubject = { raw: dn };

  // Parse "CN=..., O=..., C=..." format
  const parts = dn.split(/,\s*(?=[A-Z]+=)/);
  for (const part of parts) {
    const match = part.match(/^([A-Z]+)=(.+)$/i);
    if (match) {
      const key = match[1];
      const value = match[2];
      if (!key || !value) continue;

      const ouHandler = (v: string) => {
        if (subject.ou) {
          if (Array.isArray(subject.ou)) {
            subject.ou.push(v);
          } else {
            subject.ou = [subject.ou, v];
          }
        } else {
          subject.ou = v;
        }
      };

      const handlers: Record<string, (v: string) => void> = {
        CN: (v) => {
          subject.cn = v;
        },
        O: (v) => {
          subject.o = v;
        },
        OU: ouHandler,
        C: (v) => {
          subject.c = v;
        },
        ST: (v) => {
          subject.st = v;
        },
        L: (v) => {
          subject.l = v;
        },
      };

      const handler = handlers[key.toUpperCase()];
      if (handler) handler(value);

      // Unknown keys are ignored (still preserved in subject.raw).
    }
  }

  return subject;
};

/**
 * Format hex string with colons (for fingerprints).
 */
const formatHex = (hex: string): string => {
  return (
    hex
      .toUpperCase()
      .match(/.{1,2}/g)
      ?.join(':') || hex
  );
};

/**
 * Calculate days remaining until expiration.
 */
const daysRemaining = (notAfter: Date): number => {
  const now = new Date();
  const diff = notAfter.getTime() - now.getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24));
};

// ─────────────────────────────────────────────────────────────────────────────
// Main JSON Builder
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build JSON output for a forge certificate.
 */
const buildForgeCertJson = (
  cert: forge.pki.Certificate,
  includeChain: boolean,
  chain?: forge.pki.Certificate[]
): JsonCertificateOutput => {
  // Calculate DER bytes once for all fingerprints (avoid redundant ASN.1 encoding)
  const derBytes = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();

  const md5 = forge.md.md5.create();
  md5.update(derBytes);

  const sha1 = forge.md.sha1.create();
  sha1.update(derBytes);

  const sha256 = forge.md.sha256.create();
  sha256.update(derBytes);

  // Get public key info
  const pubKey = cert.publicKey as forge.pki.rsa.PublicKey;
  const publicKey: JsonPublicKey = {
    algorithm: 'rsaEncryption',
    size: pubKey.n ? pubKey.n.bitLength() : undefined,
  };

  const notAfter = cert.validity.notAfter;
  const notBefore = cert.validity.notBefore;
  const now = new Date();

  const output: JsonCertificateOutput = {
    type: 'certificate',
    version: cert.version + 1,
    serialNumber: cert.serialNumber,
    subject: dnAttributesToJson(cert.subject.attributes as DNAttribute[]),
    issuer: dnAttributesToJson(cert.issuer.attributes as DNAttribute[]),
    validity: {
      notBefore: notBefore.toISOString(),
      notAfter: notAfter.toISOString(),
      isValid: now >= notBefore && now <= notAfter,
      daysRemaining: daysRemaining(notAfter),
    },
    publicKey,
    fingerprints: {
      sha1: formatHex(sha1.digest().toHex()),
      sha256: formatHex(sha256.digest().toHex()),
    },
    ski: extractSKI(cert),
    aki: extractAKI(cert),
  };

  // Check if CA
  const basicConstraints = cert.getExtension('basicConstraints') as
    | { cA?: boolean; pathLenConstraint?: number }
    | undefined;
  if (basicConstraints) {
    output.isCA = basicConstraints.cA || false;
  }

  // Extract SANs
  const sanExt = cert.getExtension('subjectAltName') as
    | { altNames?: Array<{ type: number; value: string }> }
    | undefined;
  if (sanExt?.altNames) {
    output.extensions = output.extensions || {};
    output.extensions.subjectAltNames = sanExt.altNames.map((alt) => {
      const prefix = SAN_TYPE_MAP[alt.type] || `TYPE${alt.type}`;
      return `${prefix}:${alt.value}`;
    });
  }

  // Chain validation
  if (includeChain && chain && chain.length > 0) {
    const validation = validateChain(chain);
    output.chainValid = validation.allValid;
    output.chain = validation.links.map((link, index) => {
      const cn = link.cert.subject.getField('CN');
      const issuerCn = link.cert.issuer.getField('CN');
      const basicConstr = link.cert.getExtension('basicConstraints') as
        | { cA?: boolean }
        | undefined;
      return {
        index,
        subject: cn?.value ? dnValueToString(cn.value) : 'Unknown',
        issuer: issuerCn?.value ? dnValueToString(issuerCn.value) : 'Unknown',
        ski: link.ski,
        aki: link.aki,
        isCA: basicConstr?.cA || false,
        valid: link.isValid,
      };
    });
  }

  return output;
};

/**
 * Build JSON output for a native certificate (ECDSA/Ed25519).
 */
const buildNativeCertJson = (cert: X509Certificate): JsonCertificateOutput => {
  const key = cert.publicKey;
  type SupportedNativeKeyType = 'rsa' | 'ec' | 'ed25519' | 'ed448';
  const KEY_TYPE_TO_ALGO: Record<SupportedNativeKeyType, string> = {
    rsa: 'rsaEncryption',
    ec: 'id-ecPublicKey',
    ed25519: 'ED25519',
    ed448: 'ED448',
  };

  const keyType = key.asymmetricKeyType as SupportedNativeKeyType | undefined;
  const algorithm = keyType ? (KEY_TYPE_TO_ALGO[keyType] ?? 'Unknown') : 'Unknown';
  let curve: string | undefined;
  if (keyType === 'ec') {
    const keyDetails = key.asymmetricKeyDetails as { namedCurve?: string } | undefined;
    curve = keyDetails?.namedCurve;
  }

  const notAfter = new Date(cert.validTo);
  const notBefore = new Date(cert.validFrom);
  const now = new Date();

  const publicKey: JsonPublicKey = { algorithm };
  if (curve) publicKey.curve = curve;

  const output: JsonCertificateOutput = {
    type: 'certificate',
    version: 3,
    serialNumber: cert.serialNumber,
    subject: dnStringToJson(cert.subject),
    issuer: dnStringToJson(cert.issuer),
    validity: {
      notBefore: notBefore.toISOString(),
      notAfter: notAfter.toISOString(),
      isValid: now >= notBefore && now <= notAfter,
      daysRemaining: daysRemaining(notAfter),
    },
    publicKey,
    fingerprints: {
      sha1: cert.fingerprint,
      sha256: cert.fingerprint256,
    },
    isCA: cert.ca,
  };

  // Extract SANs from native cert
  const san = cert.subjectAltName;
  if (san) {
    output.extensions = output.extensions || {};
    output.extensions.subjectAltNames = san.split(', ');
  }

  return output;
};

// Type alias for forge CSR (node-forge doesn't export this type directly)
type ForgeCsr = ReturnType<typeof forge.pki.certificationRequestFromPem>;

/**
 * Build JSON output for a CSR.
 */
const buildCsrJson = (csr: ForgeCsr): JsonCsrOutput => {
  const pubKey = csr.publicKey as forge.pki.rsa.PublicKey;
  const publicKey: JsonPublicKey = {
    algorithm: 'rsaEncryption',
    size: pubKey.n ? pubKey.n.bitLength() : undefined,
  };

  const output: JsonCsrOutput = {
    type: 'csr',
    subject: dnAttributesToJson(csr.subject.attributes as DNAttribute[]),
    publicKey,
  };

  // Try to extract SANs from CSR extensions
  const extensions = getCsrExtensions(csr);
  if (extensions.length > 0) {
    const sanExt = extensions.find((e) => e.name === 'subjectAltName');
    if (sanExt?.altNames) {
      output.extensions = output.extensions || {};
      output.extensions.subjectAltNames = sanExt.altNames.map((alt) => {
        const prefix = SAN_TYPE_MAP[alt.type] || `TYPE${alt.type}`;
        return `${prefix}:${alt.value}`;
      });
    }
  }

  return output;
};

/**
 * Build JSON output for a native CSR (ECDSA/Ed25519).
 */
const buildNativeCsrJson = (csr: x509.Pkcs10CertificateRequest): JsonCsrOutput => {
  const algo = csr.publicKey.algorithm;
  const ALGO_NAME_TO_ALGO: Record<string, string> = {
    'RSASSA-PKCS1-v1_5': 'rsaEncryption',
    'RSA-PSS': 'rsaEncryption',
    ECDSA: 'id-ecPublicKey',
    Ed25519: 'ED25519',
    Ed448: 'ED448',
  };

  const algorithm = ALGO_NAME_TO_ALGO[algo.name] ?? 'Unknown';
  let curve: string | undefined;
  if (algo.name === 'ECDSA') {
    const ecAlgo = algo as EcKeyAlgorithm;
    curve = ecAlgo.namedCurve;
  }

  const publicKey: JsonPublicKey = { algorithm };
  if (curve) publicKey.curve = curve;

  const output: JsonCsrOutput = {
    type: 'csr',
    subject: dnStringToJson(csr.subject),
    publicKey,
  };

  return output;
};

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

/** Builder context for JSON output generation */
interface JsonBuilderContext {
  state: InspectState;
  shouldIncludeChain: boolean;
}

/** Handler type for JSON builders */
type JsonBuilder = (ctx: JsonBuilderContext) => JsonOutput | null;

/** Handler map for building JSON output by file type */
const JSON_BUILDERS: Record<NonNullable<InspectState['fileType']>, JsonBuilder> = {
  cert: (ctx) =>
    ctx.state.certObj
      ? buildForgeCertJson(ctx.state.certObj, ctx.shouldIncludeChain, ctx.state.certChain)
      : null,
  'native-cert': (ctx) => (ctx.state.nativeCert ? buildNativeCertJson(ctx.state.nativeCert) : null),
  csr: (ctx) => (ctx.state.csrObj ? buildCsrJson(ctx.state.csrObj) : null),
  'native-csr': (ctx) => (ctx.state.nativeCsr ? buildNativeCsrJson(ctx.state.nativeCsr) : null),
};

/**
 * Build JSON output from inspection state.
 * @param state - The inspection state containing parsed certificate/CSR
 * @param includeChain - Whether --chain flag was explicitly passed
 * @param options - Additional options (keyVerification, autoIncludeChain)
 */
export const buildJsonOutput = (
  state: InspectState,
  includeChain: boolean,
  options?: BuildJsonOptions
): JsonOutput | null => {
  // Auto-detect bundle: include chain info if certChain has multiple certs
  const isBundle = state.certChain && state.certChain.length > 1;
  const shouldIncludeChain = includeChain || !!(options?.autoIncludeChain && isBundle);

  const builder = state.fileType ? JSON_BUILDERS[state.fileType] : null;
  const output = builder?.({ state, shouldIncludeChain }) ?? null;

  // Add key verification info if provided
  if (output && options?.keyVerification) {
    output.keyVerification = options.keyVerification;
  }

  return output;
};

/**
 * Build minimal JSON output for --match-only mode.
 */
export const buildMatchOnlyOutput = (match: boolean): JsonMatchOnlyOutput => {
  return { match };
};
