/**
 * Universal certificate parser supporting RSA (node-forge) and ECDSA/Ed25519 (native crypto).
 * Provides a unified CertificateInfo interface for chain validation.
 * @module lib/cert-parser
 */

import { AsnParser } from '@peculiar/asn1-schema';
import {
  Certificate as AsnCertificate,
  AuthorityKeyIdentifier,
  SubjectKeyIdentifier,
} from '@peculiar/asn1-x509';
import { X509Certificate } from 'crypto';
import * as forge from 'node-forge';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Unified certificate information interface.
 * Abstracts differences between node-forge (RSA) and native crypto (ECDSA/Ed25519).
 */
export interface CertificateInfo {
  /** Certificate type: 'forge' for RSA, 'native' for ECDSA/Ed25519 */
  type: 'forge' | 'native';
  /** Common Name from subject */
  cn: string;
  /** Subject Distinguished Name (formatted) */
  subject: string;
  /** Issuer Distinguished Name (formatted) */
  issuer: string;
  /** Subject Key Identifier (hex, uppercase) */
  ski: string | null;
  /** Authority Key Identifier (hex, uppercase) */
  aki: string | null;
  /** Whether this is a CA certificate */
  isCA: boolean;
  /** Original PEM content */
  pem: string;
  /** Original forge certificate (if type === 'forge') */
  forgeCert?: forge.pki.Certificate;
  /** Original native certificate (if type === 'native') */
  nativeCert?: X509Certificate;
}

/**
 * Result of parsing a PEM file that may contain multiple certificates.
 */
export interface ParseResult {
  /** Successfully parsed certificates */
  certs: CertificateInfo[];
  /** Number of certificates that could not be parsed */
  errors: number;
  /** Error messages for failed parses */
  errorMessages: string[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Native Certificate Parsing (ECDSA/Ed25519)
// ─────────────────────────────────────────────────────────────────────────────

/** OID for Subject Key Identifier extension */
const OID_SKI = '2.5.29.14';
/** OID for Authority Key Identifier extension */
const OID_AKI = '2.5.29.35';

/**
 * Extract SKI from a native X509Certificate using ASN.1 parsing.
 */
const extractNativeSKI = (cert: X509Certificate): string | null => {
  try {
    const parsed = AsnParser.parse(cert.raw, AsnCertificate);
    const skiExt = parsed.tbsCertificate.extensions?.find((e) => e.extnID === OID_SKI);

    if (skiExt) {
      const ski = AsnParser.parse(skiExt.extnValue.buffer, SubjectKeyIdentifier);
      return Buffer.from(ski.buffer).toString('hex').toUpperCase();
    }
  } catch {
    // Failed to parse SKI
  }
  return null;
};

/**
 * Extract AKI from a native X509Certificate using ASN.1 parsing.
 */
const extractNativeAKI = (cert: X509Certificate): string | null => {
  try {
    const parsed = AsnParser.parse(cert.raw, AsnCertificate);
    const akiExt = parsed.tbsCertificate.extensions?.find((e) => e.extnID === OID_AKI);

    if (akiExt) {
      const aki = AsnParser.parse(akiExt.extnValue.buffer, AuthorityKeyIdentifier);
      if (aki.keyIdentifier) {
        return Buffer.from(aki.keyIdentifier.buffer).toString('hex').toUpperCase();
      }
    }
  } catch {
    // Failed to parse AKI
  }
  return null;
};

/**
 * Extract CN from a DN string (format: "CN=example.com\nO=Org").
 */
const extractCNFromDN = (dn: string): string => {
  const match = dn.match(/CN=([^\n,]+)/);
  return match?.[1]?.trim() ?? 'Unknown';
};

/**
 * Format DN for display (replace newlines with commas).
 */
const formatDN = (dn: string): string => {
  return dn.replace(/\n/g, ', ');
};

/**
 * Parse a single PEM certificate using native crypto (X509Certificate).
 * Works for ECDSA, Ed25519, and RSA certificates.
 */
const parseNativeCert = (pem: string): CertificateInfo | null => {
  try {
    const cert = new X509Certificate(pem);

    return {
      type: 'native',
      cn: extractCNFromDN(cert.subject),
      subject: formatDN(cert.subject),
      issuer: formatDN(cert.issuer),
      ski: extractNativeSKI(cert),
      aki: extractNativeAKI(cert),
      isCA: cert.ca,
      pem,
      nativeCert: cert,
    };
  } catch {
    return null;
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Forge Certificate Parsing (RSA)
// ─────────────────────────────────────────────────────────────────────────────

// Extended interface for SKI extension (node-forge specific)
interface SkiExtension {
  name: string;
  subjectKeyIdentifier?: string;
}

// Extended interface for AKI extension (node-forge specific)
interface AkiExtension {
  name: string;
  value: string;
}

/**
 * Extract SKI from a forge certificate.
 * Exported for use by chain-validator.ts.
 */
export const extractSKIFromForge = (cert: forge.pki.Certificate): string | null => {
  const skiExt = cert.extensions.find((ext) => ext.name === 'subjectKeyIdentifier') as
    | SkiExtension
    | undefined;
  if (skiExt?.subjectKeyIdentifier) {
    return skiExt.subjectKeyIdentifier.toUpperCase();
  }
  return null;
};

/**
 * Extract AKI from a forge certificate.
 * Exported for use by chain-validator.ts.
 */
export const extractAKIFromForge = (cert: forge.pki.Certificate): string | null => {
  const akiExt = cert.extensions.find((ext) => ext.name === 'authorityKeyIdentifier') as
    | AkiExtension
    | undefined;
  if (!akiExt?.value) return null;

  try {
    // Parse ASN.1 structure: SEQUENCE { [0] keyIdentifier OCTET STRING }
    const asn1 = forge.asn1.fromDer(akiExt.value);
    if (asn1.value && Array.isArray(asn1.value)) {
      // Find the keyIdentifier (context-specific tag [0])
      const keyIdElement = asn1.value.find(
        (el: forge.asn1.Asn1) => el.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && el.type === 0
      );
      if (keyIdElement?.value) {
        return forge.util.bytesToHex(keyIdElement.value as string).toUpperCase();
      }
    }
  } catch {
    // Failed to parse AKI
  }
  return null;
};

/**
 * Format forge DN attributes for display.
 */
const formatForgeDN = (attrs: forge.pki.CertificateField[]): string => {
  return attrs
    .map((attr) => {
      const name = attr.shortName || attr.name || attr.type;
      return `${name}=${attr.value}`;
    })
    .join(', ');
};

/**
 * Check if a forge certificate is a CA.
 */
const isForgeCA = (cert: forge.pki.Certificate): boolean => {
  const bcExt = cert.extensions.find((ext) => ext.name === 'basicConstraints');
  return bcExt?.cA === true;
};

/**
 * Parse a single PEM certificate using node-forge.
 * Only works for RSA certificates.
 */
const parseForgeCert = (pem: string): CertificateInfo | null => {
  try {
    const cert = forge.pki.certificateFromPem(pem);
    const cn = cert.subject.getField('CN');

    return {
      type: 'forge',
      cn: cn?.value || 'Unknown',
      subject: formatForgeDN(cert.subject.attributes),
      issuer: formatForgeDN(cert.issuer.attributes),
      ski: extractSKIFromForge(cert),
      aki: extractAKIFromForge(cert),
      isCA: isForgeCA(cert),
      pem,
      forgeCert: cert,
    };
  } catch {
    return null;
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Universal Parser
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse a single PEM certificate.
 * Tries node-forge first (RSA), falls back to native crypto (ECDSA/Ed25519).
 */
export const parseCertificate = (pem: string): CertificateInfo | null => {
  // Try forge first (works for RSA)
  const forgeCert = parseForgeCert(pem);
  if (forgeCert) return forgeCert;

  // Fallback to native (works for ECDSA/Ed25519)
  return parseNativeCert(pem);
};

/**
 * Parse PEM content that may contain multiple certificates.
 * Returns all successfully parsed certificates.
 */
export const parsePemCertificates = (pemContent: string): ParseResult => {
  const result: ParseResult = {
    certs: [],
    errors: 0,
    errorMessages: [],
  };

  const regex = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;
  const matches = pemContent.match(regex);

  if (!matches) {
    return result;
  }

  for (const pem of matches) {
    const cert = parseCertificate(pem);
    if (cert) {
      result.certs.push(cert);
    } else {
      result.errors++;
      result.errorMessages.push(`Failed to parse certificate`);
    }
  }

  return result;
};

/**
 * Check if two certificates have matching SKI/AKI (issuer relationship).
 * Returns true if cert's AKI matches issuer's SKI.
 */
export const isIssuedBy = (cert: CertificateInfo, issuer: CertificateInfo): boolean => {
  if (!cert.aki || !issuer.ski) return false;
  return cert.aki === issuer.ski;
};

/**
 * Check if a certificate is self-signed (SKI === AKI or no AKI).
 */
export const isSelfSigned = (cert: CertificateInfo): boolean => {
  if (!cert.aki) return true; // No AKI usually means self-signed
  if (!cert.ski) return false;
  return cert.ski === cert.aki;
};

// ─────────────────────────────────────────────────────────────────────────────
// Chain Validation (Universal)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Chain link validation result.
 */
export interface ChainLinkInfo {
  cert: CertificateInfo;
  isValid: boolean;
  validationError?: string;
}

/**
 * Chain validation result.
 */
export interface ChainValidationInfo {
  links: ChainLinkInfo[];
  allValid: boolean;
  errors: string[];
}

/**
 * Validate a certificate chain using AKI/SKI matching.
 * Chain order: [leaf, intermediate(s), root]
 */
export const validateChainUniversal = (certs: CertificateInfo[]): ChainValidationInfo => {
  const links: ChainLinkInfo[] = certs.map((cert) => ({
    cert,
    isValid: true,
  }));
  const errors: string[] = [];
  let allValid = true;

  // Validate AKI matches issuer's SKI for each link
  for (let i = 0; i < links.length - 1; i++) {
    const link = links[i]!;
    const issuerLink = links[i + 1]!;

    if (link.cert.aki && issuerLink.cert.ski) {
      if (link.cert.aki !== issuerLink.cert.ski) {
        link.isValid = false;
        allValid = false;
        const error = `Certificate ${i} AKI (${link.cert.aki.substring(0, 16)}...) does not match certificate ${i + 1} SKI (${issuerLink.cert.ski.substring(0, 16)}...)`;
        link.validationError = error;
        errors.push(error);
      }
    } else if (!link.cert.aki && i < links.length - 1) {
      link.validationError = 'No AKI (cannot verify chain link)';
    }
  }

  return { links, allValid, errors };
};

/**
 * Result of chain sorting operation.
 */
export interface SortChainInfoResult {
  sorted: CertificateInfo[];
  wasReordered: boolean;
  orphans: CertificateInfo[];
  reorderLog: string[];
}

/**
 * Sort certificates by AKI/SKI to form a valid chain.
 * Starting from a leaf certificate, builds the chain by matching
 * each certificate's AKI with the next certificate's SKI.
 */
export const sortChainByAKIUniversal = (
  leaf: CertificateInfo,
  others: CertificateInfo[]
): SortChainInfoResult => {
  const sorted: CertificateInfo[] = [leaf];
  const remaining = [...others];
  const reorderLog: string[] = [];
  const originalOrder = others.map((c) => c.cn);

  let current = leaf;
  let iterations = 0;
  const maxIterations = remaining.length + 1;

  while (remaining.length > 0 && iterations < maxIterations) {
    iterations++;
    const currentAKI = current.aki;

    if (!currentAKI) {
      break; // Self-signed or root
    }

    const issuerIndex = remaining.findIndex((cert) => cert.ski === currentAKI);

    if (issuerIndex === -1) {
      break; // No matching issuer
    }

    const issuer = remaining.splice(issuerIndex, 1)[0]!;
    sorted.push(issuer);
    current = issuer;
  }

  const sortedOthers = sorted.slice(1).map((c) => c.cn);
  const wasReordered =
    sortedOthers.length !== originalOrder.length ||
    sortedOthers.some((cn, i) => cn !== originalOrder[i]);

  if (wasReordered && sortedOthers.length > 0) {
    reorderLog.push('Chain auto-sorted by AKI/SKI matching:');
    sorted.forEach((cert, i) => {
      const prefix = i === 0 ? '  📄 Leaf' : i === sorted.length - 1 ? '  🔐 Root' : `  📋 Int${i}`;
      reorderLog.push(`${prefix}: ${cert.cn}`);
    });
  }

  return {
    sorted,
    wasReordered,
    orphans: remaining,
    reorderLog,
  };
};

/**
 * Result of automatic chain detection.
 */
export interface AutoChainInfoResult {
  chain: CertificateInfo[] | null;
  log: string[];
  multipleLeafs: boolean;
  leafCandidates: CertificateInfo[];
}

/**
 * Automatically detect and build a certificate chain from a set of certificates.
 * Identifies leaf (end-entity), intermediates, and root based on AKI/SKI.
 */
export const buildAutoChainUniversal = (certs: CertificateInfo[]): AutoChainInfoResult => {
  const log: string[] = [];

  if (certs.length === 0) {
    log.push('❌ No certificates to analyze');
    return { chain: null, log, multipleLeafs: false, leafCandidates: [] };
  }

  if (certs.length === 1) {
    log.push('ℹ️  Single certificate provided');
    return { chain: certs, log, multipleLeafs: false, leafCandidates: certs };
  }

  // Find leaf candidates: certificates that don't sign any other certificate
  const leafCandidates = certs.filter((cert) => {
    // A leaf is not a CA and doesn't have its SKI referenced as AKI by any other cert
    if (cert.isCA) return false;
    return !certs.some((other) => other.aki === cert.ski && other !== cert);
  });

  // If no leaf found by CA flag, try by AKI reference
  if (leafCandidates.length === 0) {
    const byAKIRef = certs.filter(
      (cert) => !certs.some((other) => other.aki === cert.ski && other !== cert)
    );
    if (byAKIRef.length > 0) {
      leafCandidates.push(...byAKIRef.filter((c) => !c.isCA));
    }
  }

  log.push(`🔍 Found ${leafCandidates.length} leaf candidate(s)`);

  if (leafCandidates.length > 1) {
    log.push('⚠️  Multiple leaf certificates detected');
    return { chain: null, log, multipleLeafs: true, leafCandidates };
  }

  if (leafCandidates.length === 0) {
    log.push('❌ Could not detect leaf certificate');
    return { chain: null, log, multipleLeafs: false, leafCandidates: [] };
  }

  const leaf = leafCandidates[0]!;
  const others = certs.filter((c) => c !== leaf);

  log.push(`📄 Leaf: ${leaf.cn}`);

  // Sort by AKI/SKI
  const sortResult = sortChainByAKIUniversal(leaf, others);
  log.push(...sortResult.reorderLog);

  if (sortResult.orphans.length > 0) {
    log.push(`⚠️  ${sortResult.orphans.length} orphan(s) excluded from chain`);
  }

  return {
    chain: sortResult.sorted,
    log,
    multipleLeafs: false,
    leafCandidates,
  };
};
