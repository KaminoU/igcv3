/**
 * ECC Provider - ECDSA and Ed25519 key and CSR generation using @peculiar/x509.
 * This provider handles modern cryptographic algorithms not supported by node-forge.
 *
 * @remarks
 * This class uses constructor injection and should be instantiated via the
 * composition root in index.ts. For testing, create instances directly.
 *
 * @module services/ecc-provider
 */

import { Crypto } from '@peculiar/webcrypto';
import * as x509 from '@peculiar/x509';
import { assertNever } from '../utils/errors';
import { bufferToPem } from '../utils/formatting';

// Initialize WebCrypto provider for @peculiar/x509
const crypto = new Crypto();
x509.cryptoProvider.set(crypto);

/** Supported ECDSA curves */
export type EcdsaCurve = 'P-256' | 'P-384' | 'P-521';

/** Supported key algorithms for ECC provider */
export type EccAlgorithm = 'ecdsa' | 'ed25519';

/** Key pair result from ECC generation */
export interface EccKeyPair {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  algorithm: EccAlgorithm;
  curve?: EcdsaCurve;
}

/** Subject fields for CSR generation */
export interface EccSubject {
  commonName: string;
  countryName?: string;
  stateOrProvinceName?: string;
  localityName?: string;
  organizationName?: string;
  organizationalUnitName?: string | string[];
}

/** Options for CSR generation */
export interface EccCsrOptions {
  keyPair: EccKeyPair;
  subject: EccSubject;
  sanDnsNames?: string[];
  sanIpAddresses?: string[];
  sanEmails?: string[];
  extensions?: {
    serverAuth?: boolean;
    clientAuth?: boolean;
  };
}

/**
 * ECC Provider for ECDSA and Ed25519 cryptographic operations.
 *
 * @remarks
 * Uses dependency injection pattern. Instantiate directly or via composition root.
 *
 * @example
 * ```typescript
 * const eccProvider = new EccProvider();
 * const keyPair = await eccProvider.generateEcdsaKeyPair('P-256');
 * ```
 */
export class EccProvider {
  /**
   * Creates an instance of EccProvider.
   * The WebCrypto provider is initialized at module load time.
   */
  constructor() {
    // No initialization needed - crypto provider is set at module load
  }

  /**
   * Generate an ECDSA key pair.
   * @param curve - The elliptic curve to use (P-256, P-384, P-521)
   * @returns The generated key pair
   *
   * @remarks
   * The cast to `CryptoKeyPair` is required because WebCrypto's `generateKey`
   * returns `CryptoKeyPair | CryptoKey` depending on parameters. When called
   * with extractable=true and key usages for asymmetric operations, it always
   * returns `CryptoKeyPair`. This is a known limitation of the WebCrypto API types.
   * @see https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/generateKey
   */
  async generateEcdsaKeyPair(curve: EcdsaCurve): Promise<EccKeyPair> {
    const algorithm: EcKeyGenParams = {
      name: 'ECDSA',
      namedCurve: curve,
    };

    // WebCrypto API returns CryptoKeyPair | CryptoKey. When generating a key pair
    // with extractable=true and sign/verify usages, it always returns CryptoKeyPair.
    // This cast is safe and documented - see JSDoc above.
    const keyPair = (await crypto.subtle.generateKey(algorithm, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;

    return {
      privateKey: keyPair.privateKey,
      publicKey: keyPair.publicKey,
      algorithm: 'ecdsa',
      curve,
    };
  }

  /**
   * Generate an Ed25519 key pair.
   * @returns The generated key pair
   *
   * @remarks
   * The cast to `CryptoKeyPair` is required because WebCrypto's `generateKey`
   * returns `CryptoKeyPair | CryptoKey` depending on parameters. When called
   * with extractable=true and key usages for asymmetric operations, it always
   * returns `CryptoKeyPair`. This is a known limitation of the WebCrypto API types.
   * @see https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/generateKey
   */
  async generateEd25519KeyPair(): Promise<EccKeyPair> {
    const algorithm = { name: 'Ed25519' };

    // WebCrypto API returns CryptoKeyPair | CryptoKey. When generating a key pair
    // with extractable=true and sign/verify usages, it always returns CryptoKeyPair.
    // This cast is safe and documented - see JSDoc above.
    const keyPair = (await crypto.subtle.generateKey(algorithm, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;

    return {
      privateKey: keyPair.privateKey,
      publicKey: keyPair.publicKey,
      algorithm: 'ed25519',
    };
  }

  /**
   * Generate a key pair based on algorithm configuration.
   * @param algo - The algorithm to use ('ecdsa' or 'ed25519')
   * @param curve - The curve for ECDSA (required for ECDSA)
   * @returns The generated key pair
   * @throws {Error} If algo is 'ecdsa' and curve is not provided
   */
  async generateKeyPair(algo: EccAlgorithm, curve?: EcdsaCurve): Promise<EccKeyPair> {
    switch (algo) {
      case 'ecdsa':
        if (!curve) {
          throw new Error('Curve is required for ECDSA key generation');
        }
        return this.generateEcdsaKeyPair(curve);
      case 'ed25519':
        return this.generateEd25519KeyPair();
      default:
        return assertNever(algo, `Unsupported ECC algorithm`);
    }
  }

  /**
   * Export a private key to PEM format.
   * @param privateKey - The CryptoKey to export
   * @returns PEM-encoded private key
   */
  async exportPrivateKeyPem(privateKey: CryptoKey): Promise<string> {
    const pkcs8 = await crypto.subtle.exportKey('pkcs8', privateKey);
    return bufferToPem(Buffer.from(pkcs8), 'PRIVATE KEY');
  }

  /**
   * Export a private key to DER format.
   * @param privateKey - The CryptoKey to export
   * @returns DER-encoded private key as Buffer
   */
  async exportPrivateKeyDer(privateKey: CryptoKey): Promise<Buffer> {
    const pkcs8 = await crypto.subtle.exportKey('pkcs8', privateKey);
    return Buffer.from(pkcs8);
  }

  /**
   * Export a public key to PEM format.
   * @param publicKey - The CryptoKey to export
   * @returns PEM-encoded public key
   */
  async exportPublicKeyPem(publicKey: CryptoKey): Promise<string> {
    const spki = await crypto.subtle.exportKey('spki', publicKey);
    return bufferToPem(Buffer.from(spki), 'PUBLIC KEY');
  }

  /**
   * Build the subject distinguished name string for x509.
   * @param subject - The subject fields
   * @returns DN string in x509 format
   */
  private buildSubjectDN(subject: EccSubject): string {
    const parts: string[] = [];

    if (subject.countryName) {
      parts.push(`C=${subject.countryName}`);
    }
    if (subject.stateOrProvinceName) {
      parts.push(`ST=${subject.stateOrProvinceName}`);
    }
    if (subject.localityName) {
      parts.push(`L=${subject.localityName}`);
    }
    if (subject.organizationName) {
      parts.push(`O=${subject.organizationName}`);
    }
    if (subject.organizationalUnitName) {
      const ous = Array.isArray(subject.organizationalUnitName)
        ? subject.organizationalUnitName
        : [subject.organizationalUnitName];
      ous.forEach((ou) => parts.push(`OU=${ou}`));
    }
    parts.push(`CN=${subject.commonName}`);

    return parts.join(', ');
  }

  /**
   * Get the signing algorithm for CSR based on key algorithm.
   * @param keyPair - The key pair to sign with
   * @returns The algorithm identifier for x509
   */
  private getSigningAlgorithm(keyPair: EccKeyPair): Algorithm | EcdsaParams {
    if (keyPair.algorithm === 'ed25519') {
      return { name: 'Ed25519' };
    }

    // ECDSA - use SHA hash matching curve strength
    const hashAlgo =
      keyPair.curve === 'P-521' ? 'SHA-512' : keyPair.curve === 'P-384' ? 'SHA-384' : 'SHA-256';

    return {
      name: 'ECDSA',
      hash: hashAlgo,
    };
  }

  /**
   * Build CSR extensions from options.
   * @param options - CSR options with SANs and extensions
   * @returns Array of x509 extensions
   */
  private buildCsrExtensions(options: EccCsrOptions): x509.Extension[] {
    const { sanDnsNames, sanIpAddresses, sanEmails, extensions } = options;
    const csrExtensions: x509.Extension[] = [];

    // Subject Alternative Names
    const sanEntries: x509.GeneralName[] = [];
    if (sanDnsNames?.length) {
      sanDnsNames.forEach((dns) => sanEntries.push(new x509.GeneralName('dns', dns)));
    }
    if (sanIpAddresses?.length) {
      sanIpAddresses.forEach((ip) => sanEntries.push(new x509.GeneralName('ip', ip)));
    }
    if (sanEmails?.length) {
      sanEmails.forEach((email) => sanEntries.push(new x509.GeneralName('email', email)));
    }

    if (sanEntries.length > 0) {
      const sanExtension = new x509.SubjectAlternativeNameExtension(sanEntries, false);
      csrExtensions.push(sanExtension);
    }

    // Extended Key Usage
    if (extensions?.serverAuth || extensions?.clientAuth) {
      const ekuOids: string[] = [];
      if (extensions.serverAuth) {
        ekuOids.push(x509.ExtendedKeyUsage.serverAuth);
      }
      if (extensions.clientAuth) {
        ekuOids.push(x509.ExtendedKeyUsage.clientAuth);
      }
      const ekuExtension = new x509.ExtendedKeyUsageExtension(ekuOids, false);
      csrExtensions.push(ekuExtension);
    }

    return csrExtensions;
  }

  /**
   * Build and generate a CSR object.
   * @param options - CSR generation options
   * @returns The generated CSR object
   */
  private async buildCsr(options: EccCsrOptions): Promise<x509.Pkcs10CertificateRequest> {
    const { keyPair, subject } = options;

    const subjectDN = this.buildSubjectDN(subject);
    const signingAlgorithm = this.getSigningAlgorithm(keyPair);
    const csrExtensions = this.buildCsrExtensions(options);

    return x509.Pkcs10CertificateRequestGenerator.create({
      name: subjectDN,
      keys: {
        privateKey: keyPair.privateKey,
        publicKey: keyPair.publicKey,
      },
      signingAlgorithm,
      extensions: csrExtensions,
    });
  }

  /**
   * Create a Certificate Signing Request (CSR).
   * @param options - CSR generation options
   * @returns PEM-encoded CSR
   */
  async createCsr(options: EccCsrOptions): Promise<string> {
    const csr = await this.buildCsr(options);
    return csr.toString('pem');
  }

  /**
   * Create a CSR and return as DER format.
   * @param options - CSR generation options
   * @returns DER-encoded CSR as Buffer
   */
  async createCsrDer(options: EccCsrOptions): Promise<Buffer> {
    const csr = await this.buildCsr(options);
    return Buffer.from(csr.rawData);
  }
}
