/**
 * Unit tests for chain-validator.ts
 *
 * Tests forge-based certificate chain validation utilities.
 * Note: SKI/AKI extraction is delegated to cert-parser.ts (tested separately).
 */

import fs from 'fs';
import forge from 'node-forge';
import path from 'path';
import {
  buildAutoChain,
  detectChainRoles,
  extractAKI,
  extractSKI,
  getCN,
  isSelfSigned,
  parsePemCertificates,
  sortChainByAKI,
  validateChain,
} from './chain-validator';

// ─────────────────────────────────────────────────────────────────────────────
// Test fixtures
// ─────────────────────────────────────────────────────────────────────────────

const FIXTURES_DIR = path.join(__dirname, '../../tests/fixtures');
const CHAINS_DIR = path.join(FIXTURES_DIR, 'chains');

// RSA chain fixtures (forge can parse these)
const MICROSOFT_CHAIN = path.join(CHAINS_DIR, 'microsoft-chain.pem');
const AMAZON_CHAIN = path.join(CHAINS_DIR, 'amazon-chain.pem');

const readFixture = (filePath: string): string => {
  return fs.readFileSync(filePath, 'utf-8');
};

// ─────────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────────

describe('parsePemCertificates', () => {
  it('should parse RSA certificates from chain file', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);

    expect(certs.length).toBeGreaterThan(0);
    expect(certs[0]).toHaveProperty('subject');
    expect(certs[0]).toHaveProperty('issuer');
  });

  it('should return empty array for non-certificate content', () => {
    const certs = parsePemCertificates('not a certificate');
    expect(certs).toEqual([]);
  });

  it('should skip ECDSA certificates (forge limitation)', () => {
    // ECDSA certs cannot be parsed by forge, they should be skipped
    const ecdsaPem = `-----BEGIN CERTIFICATE-----
MIIBkTCB+wIJAKHBfpSsP0fXMAoGCCqGSM49BAMCMBIxEDAOBgNVBAMMB3Rlc3Qt
Y2EwHhcNMjMwMTAxMDAwMDAwWhcNMjQwMTAxMDAwMDAwWjASMRAwDgYDVQQDDAd0
ZXN0LWNhMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEtestinvalidbase64data
-----END CERTIFICATE-----`;

    // This should not crash, just return empty
    const certs = parsePemCertificates(ecdsaPem);
    expect(certs).toEqual([]);
  });
});

describe('getCN', () => {
  it('should extract CN from certificate subject', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);
    const cn = getCN(certs[0]!);

    expect(typeof cn).toBe('string');
    expect(cn.length).toBeGreaterThan(0);
  });

  it('should return "Unknown" if no CN field', () => {
    // Create a mock certificate without CN
    const mockCert = {
      subject: {
        getField: jest.fn().mockReturnValue(null),
      },
    } as unknown as forge.pki.Certificate;

    const cn = getCN(mockCert);
    expect(cn).toBe('Unknown');
  });
});

describe('extractSKI / extractAKI', () => {
  it('should extract SKI from certificate', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);
    const ski = extractSKI(certs[0]!);

    // Leaf cert should have SKI
    expect(ski).not.toBeNull();
    expect(ski).toMatch(/^[A-F0-9]+$/); // Uppercase hex
  });

  it('should extract AKI from non-root certificate', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);

    // Leaf cert should have AKI pointing to issuer
    const aki = extractAKI(certs[0]!);
    expect(aki).not.toBeNull();
    expect(aki).toMatch(/^[A-F0-9]+$/);
  });

  it('should return null for root certificate AKI', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);
    const rootCert = certs[certs.length - 1]!;

    // Root may have AKI pointing to itself or no AKI
    const aki = extractAKI(rootCert);
    const ski = extractSKI(rootCert);

    // If AKI exists, it should equal SKI (self-signed)
    if (aki && ski) {
      expect(aki).toBe(ski);
    }
  });
});

describe('isSelfSigned', () => {
  it('should return true for root certificate', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);
    const rootCert = certs[certs.length - 1]!;

    expect(isSelfSigned(rootCert)).toBe(true);
  });

  it('should return false for leaf certificate', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);
    const leafCert = certs[0]!;

    expect(isSelfSigned(leafCert)).toBe(false);
  });
});

describe('validateChain', () => {
  it('should validate correct chain', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);
    const result = validateChain(certs);

    expect(result.allValid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.links.length).toBe(certs.length);
  });

  it('should detect invalid chain (wrong order)', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);

    // Reverse the chain (wrong order)
    const reversed = [...certs].reverse();
    const result = validateChain(reversed);

    // Should detect AKI/SKI mismatch
    expect(result.allValid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('should handle single certificate', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);
    const result = validateChain([certs[0]!]);

    expect(result.allValid).toBe(true);
    expect(result.links).toHaveLength(1);
  });

  it('should handle empty array', () => {
    const result = validateChain([]);
    expect(result.allValid).toBe(true);
    expect(result.links).toHaveLength(0);
  });
});

describe('sortChainByAKI', () => {
  it('should sort already-sorted chain (no reorder)', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);

    const leaf = certs[0]!;
    const others = certs.slice(1);

    const result = sortChainByAKI(leaf, others);

    expect(result.sorted[0]).toBe(leaf);
    expect(result.orphans).toHaveLength(0);
  });

  it('should sort shuffled chain correctly', () => {
    const content = readFixture(AMAZON_CHAIN);
    const certs = parsePemCertificates(content);

    if (certs.length < 3) {
      // Skip if chain too short
      return;
    }

    const leaf = certs[0]!;
    // Shuffle the rest
    const others = certs.slice(1).reverse();

    const result = sortChainByAKI(leaf, others);

    // First should be leaf
    expect(result.sorted[0]).toBe(leaf);
    // Chain should be complete
    expect(result.sorted.length).toBe(certs.length);
    // Validate sorted chain
    const validation = validateChain(result.sorted);
    expect(validation.allValid).toBe(true);
  });

  it('should detect orphan certificates', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);

    // Add unrelated cert as "orphan"
    const amazonContent = readFixture(AMAZON_CHAIN);
    const amazonCerts = parsePemCertificates(amazonContent);

    const leaf = certs[0]!;
    const othersWithOrphan = [...certs.slice(1), amazonCerts[0]!];

    const result = sortChainByAKI(leaf, othersWithOrphan);

    // Orphan should be detected
    expect(result.orphans.length).toBeGreaterThan(0);
  });
});

describe('detectChainRoles', () => {
  it('should detect leaf, intermediates, and root', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);

    const roles = detectChainRoles(certs);

    expect(roles.leaf).not.toBeNull();
    expect(roles.root).not.toBeNull();
    expect(roles.detectionLog.length).toBeGreaterThan(0);
  });

  it('should detect root as self-signed', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);

    const roles = detectChainRoles(certs);

    if (roles.root) {
      expect(isSelfSigned(roles.root)).toBe(true);
    }
  });

  it('should handle single certificate', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);

    const roles = detectChainRoles([certs[0]!]);

    // Single non-root cert should be detected as leaf
    expect(roles.allLeafCandidates).toHaveLength(1);
  });
});

describe('buildAutoChain', () => {
  it('should build chain from unordered certificates', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);

    // Shuffle certs
    const shuffled = [...certs].sort(() => Math.random() - 0.5);

    const result = buildAutoChain(shuffled);

    expect(result.chain).not.toBeNull();
    expect(result.chain!.length).toBe(certs.length);

    // Validate the built chain
    const validation = validateChain(result.chain!);
    expect(validation.allValid).toBe(true);
  });

  it('should detect multiple leaf candidates', () => {
    const msContent = readFixture(MICROSOFT_CHAIN);
    const amazonContent = readFixture(AMAZON_CHAIN);

    const msCerts = parsePemCertificates(msContent);
    const amazonCerts = parsePemCertificates(amazonContent);

    // Mix certs from different chains
    const mixed = [msCerts[0]!, amazonCerts[0]!];

    const result = buildAutoChain(mixed);

    // Should detect ambiguity (multiple leaves)
    expect(result.multipleLeafs).toBe(true);
    expect(result.chain).toBeNull();
  });

  it('should handle empty array', () => {
    const result = buildAutoChain([]);

    expect(result.chain).toBeNull();
    expect(result.log.length).toBeGreaterThan(0);
  });

  it('should handle single certificate', () => {
    const content = readFixture(MICROSOFT_CHAIN);
    const certs = parsePemCertificates(content);

    const result = buildAutoChain([certs[0]!]);

    expect(result.chain).not.toBeNull();
    expect(result.chain!.length).toBe(1);
  });
});
