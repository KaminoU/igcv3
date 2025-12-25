import fs from 'fs/promises';
import * as ipaddr from 'ipaddr.js';
import forge from 'node-forge';
import path from 'path';
import { SAN_TYPE } from '../config/constants';
import { ensureDir, FILE_PERMISSIONS, fileExists, readTextFile } from '../utils/file';
import { assertNever } from '../utils/errors';
import { logger } from '../utils/logger';
import { EccKeyPair, EccProvider, EcdsaCurve } from './ecc-provider';

// ─────────────────────────────────────────────────────────────────────────────
// Interfaces
// ─────────────────────────────────────────────────────────────────────────────

/** RSA key pair options */
export interface RsaKeyPairOptions {
  algo: 'rsa';
  size?: 2048 | 4096;
}

/** ECDSA key pair options */
export interface EcdsaKeyPairOptions {
  algo: 'ecdsa';
  curve: EcdsaCurve;
}

/** Ed25519 key pair options */
export interface Ed25519KeyPairOptions {
  algo: 'ed25519';
}

/** Union type for all key pair options */
export type KeyPairOptions = RsaKeyPairOptions | EcdsaKeyPairOptions | Ed25519KeyPairOptions;

/** RSA generated key pair (node-forge) */
export interface RsaGeneratedKeyPair {
  type: 'rsa';
  privateKey: forge.pki.PrivateKey;
  publicKey: forge.pki.PublicKey;
  privateKeyPem: string;
  publicKeyPem: string;
}

/** ECC generated key pair (WebCrypto) */
export interface EccGeneratedKeyPair {
  type: 'ecdsa' | 'ed25519';
  keyPair: EccKeyPair;
  privateKeyPem: string;
  publicKeyPem: string;
}

/** Union type for all generated key pairs */
export type GeneratedKeyPair = RsaGeneratedKeyPair | EccGeneratedKeyPair;

export interface CsrSubject {
  commonName: string;
  countryName?: string;
  stateOrProvinceName?: string;
  localityName?: string;
  organizationName?: string;
  organizationalUnitName?: string | string[];
  emailAddress?: string;
}

export interface CsrOptions {
  keyPair: GeneratedKeyPair;
  subject: CsrSubject;
  extensions?: {
    subjectAltName?: string[];
    serverAuth?: boolean;
    clientAuth?: boolean;
  };
  signatureAlgo?: 'sha256' | 'sha384' | 'sha512';
  encoding?: 'pem' | 'der';
}
/**
 * PKI Service for cryptographic operations including key generation and CSR creation.
 *
 * @remarks
 * Uses dependency injection pattern. The EccProvider dependency must be passed
 * to the constructor. Instantiate via composition root or directly for testing.
 *
 * @example
 * ```typescript
 * const eccProvider = new EccProvider();
 * const pkiService = new PkiService(eccProvider);
 * const keyPair = await pkiService.generateKeyPair({ algo: 'rsa', size: 2048 });
 * ```
 */
export class PkiService {
  private readonly eccProvider: EccProvider;

  /**
   * Creates an instance of PkiService.
   * @param eccProvider - The ECC provider for ECDSA/Ed25519 operations
   */
  constructor(eccProvider: EccProvider) {
    this.eccProvider = eccProvider;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Key Pair Generation (Unified API)
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Generates a key pair based on the provided options.
   * Uses a switch for native type narrowing without casting.
   */
  public async generateKeyPair(options: KeyPairOptions): Promise<GeneratedKeyPair> {
    switch (options.algo) {
      case 'rsa':
        // Here, TS knows options is RsaKeyPairOptions automatically
        logger.debug(`Generating RSA key pair (${options.size ?? 2048} bits)...`);
        return this.generateRsaKeyPair(options.size ?? 2048);

      case 'ecdsa':
        // Here, TS knows options is EcdsaKeyPairOptions
        logger.debug(`Generating ECDSA key pair (${options.curve})...`);
        return this.generateEcdsaKeyPair(options.curve);

      case 'ed25519':
        return this.generateEd25519KeyPair();

      default:
        // Safety net for exhaustiveness
        return assertNever(options);
    }
  }

  /**
   * Generate RSA Key Pair (via node-forge)
   */
  private async generateRsaKeyPair(bits: number): Promise<RsaGeneratedKeyPair> {
    return new Promise((resolve, reject) => {
      forge.pki.rsa.generateKeyPair({ bits, workers: -1 }, (err, keypair) => {
        if (err) {
          return reject(err);
        }
        resolve({
          type: 'rsa',
          privateKey: keypair.privateKey,
          publicKey: keypair.publicKey,
          privateKeyPem: forge.pki.privateKeyToPem(keypair.privateKey),
          publicKeyPem: forge.pki.publicKeyToPem(keypair.publicKey),
        });
      });
    });
  }

  /**
   * Generate ECDSA Key Pair (via @peculiar/x509)
   */
  private async generateEcdsaKeyPair(curve: EcdsaCurve): Promise<EccGeneratedKeyPair> {
    const keyPair = await this.eccProvider.generateEcdsaKeyPair(curve);
    const privateKeyPem = await this.eccProvider.exportPrivateKeyPem(keyPair.privateKey);
    const publicKeyPem = await this.eccProvider.exportPublicKeyPem(keyPair.publicKey);

    return {
      type: 'ecdsa',
      keyPair,
      privateKeyPem,
      publicKeyPem,
    };
  }

  /**
   * Generate Ed25519 Key Pair (via @peculiar/x509)
   */
  private async generateEd25519KeyPair(): Promise<EccGeneratedKeyPair> {
    const keyPair = await this.eccProvider.generateEd25519KeyPair();
    const privateKeyPem = await this.eccProvider.exportPrivateKeyPem(keyPair.privateKey);
    const publicKeyPem = await this.eccProvider.exportPublicKeyPem(keyPair.publicKey);

    return {
      type: 'ed25519',
      keyPair,
      privateKeyPem,
      publicKeyPem,
    };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // CSR Generation (Unified API)
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Create a Certificate Signing Request (CSR)
   * Routes to RSA (node-forge) or ECC (@peculiar/x509) based on key type
   */
  public async createCsr(options: CsrOptions): Promise<string | Buffer> {
    if (options.keyPair.type === 'rsa') {
      return this.createRsaCsr(options);
    } else {
      return this.createEccCsr(options);
    }
  }

  /**
   * Create CSR with RSA key (node-forge) - synchronous for backward compatibility.
   * @param options - CSR generation options including subject, extensions, and key pair
   * @returns PEM string or DER Buffer depending on options.encoding
   * @throws {Error} If key pair is not RSA type
   * @throws {Error} If SAN contains invalid IP address
   */
  public createRsaCsr(options: CsrOptions): string | Buffer {
    if (options.keyPair.type !== 'rsa') {
      throw new Error('createRsaCsr requires an RSA key pair');
    }
    logger.debug('Creating Certificate Signing Request (CSR) with RSA...');
    const csr = forge.pki.createCertificationRequest();
    csr.publicKey = options.keyPair.publicKey;

    const attrs = [
      { name: 'commonName', value: options.subject.commonName },
      { name: 'countryName', value: options.subject.countryName },
      { name: 'stateOrProvinceName', value: options.subject.stateOrProvinceName },
      { name: 'localityName', value: options.subject.localityName },
      { name: 'organizationName', value: options.subject.organizationName },
    ];

    if (options.subject.organizationalUnitName) {
      if (Array.isArray(options.subject.organizationalUnitName)) {
        options.subject.organizationalUnitName.forEach((ou) => {
          attrs.push({ name: 'organizationalUnitName', value: ou });
        });
      } else {
        attrs.push({
          name: 'organizationalUnitName',
          value: options.subject.organizationalUnitName,
        });
      }
    }

    if (options.subject.emailAddress) {
      attrs.push({ name: 'emailAddress', value: options.subject.emailAddress });
    }

    // Filter out undefined values
    const validAttrs = attrs.filter((a) => a.value !== undefined);

    csr.setSubject(validAttrs);

    // Add Extensions (SANs)
    if (options.extensions?.subjectAltName && options.extensions.subjectAltName.length > 0) {
      const altNames = this.parseSANsForForge(options.extensions.subjectAltName);

      csr.setAttributes([
        {
          name: 'extensionRequest',
          extensions: [
            {
              name: 'subjectAltName',
              altNames: altNames,
            },
          ],
        },
      ]);
    }

    // Sign the CSR
    const digestCreators = {
      sha256: () => forge.md.sha256.create(),
      sha384: () => forge.md.sha384.create(),
      sha512: () => forge.md.sha512.create(),
    } satisfies Record<NonNullable<CsrOptions['signatureAlgo']>, () => forge.md.MessageDigest>;

    const algo = options.signatureAlgo ?? 'sha256';
    const md = digestCreators[algo]();

    logger.debug(`Signing CSR with ${options.signatureAlgo || 'sha256'}...`);
    csr.sign(options.keyPair.privateKey as forge.pki.rsa.PrivateKey, md);

    if (options.encoding === 'der') {
      logger.debug('Encoding CSR as DER...');
      const asn1 = forge.pki.certificationRequestToAsn1(csr);
      const der = forge.asn1.toDer(asn1).getBytes();
      return Buffer.from(der, 'binary');
    }

    return forge.pki.certificationRequestToPem(csr);
  }

  /**
   * Create CSR with ECC key (ECDSA or Ed25519) via @peculiar/x509.
   * @param options - CSR generation options including subject, extensions, and key pair
   * @returns PEM string or DER Buffer depending on options.encoding
   * @throws {Error} If key pair is RSA type (use createRsaCsr instead)
   */
  private async createEccCsr(options: CsrOptions): Promise<string | Buffer> {
    if (options.keyPair.type === 'rsa') {
      throw new Error('createEccCsr requires an ECC key pair');
    }

    logger.debug(
      `Creating Certificate Signing Request (CSR) with ${options.keyPair.type.toUpperCase()}...`
    );

    // Parse SANs from "TYPE:value" format
    const sanDnsNames: string[] = [];
    const sanIpAddresses: string[] = [];
    const sanEmails: string[] = [];

    if (options.extensions?.subjectAltName) {
      const sanHandlers: Record<string, (value: string) => void> = {
        DNS: (v) => sanDnsNames.push(v),
        IP: (v) => sanIpAddresses.push(v),
        EMAIL: (v) => sanEmails.push(v),
      };

      for (const san of options.extensions.subjectAltName) {
        const colonIndex = san.indexOf(':');
        const type = colonIndex > 0 ? san.substring(0, colonIndex).toUpperCase() : 'DNS';
        const value = colonIndex > 0 ? san.substring(colonIndex + 1) : san;
        sanHandlers[type]?.(value);
      }
    }

    const csrResult =
      options.encoding === 'der'
        ? await this.eccProvider.createCsrDer({
            keyPair: options.keyPair.keyPair,
            subject: {
              commonName: options.subject.commonName,
              countryName: options.subject.countryName,
              stateOrProvinceName: options.subject.stateOrProvinceName,
              localityName: options.subject.localityName,
              organizationName: options.subject.organizationName,
              organizationalUnitName: options.subject.organizationalUnitName,
            },
            sanDnsNames,
            sanIpAddresses,
            sanEmails,
            extensions: {
              serverAuth: options.extensions?.serverAuth,
              clientAuth: options.extensions?.clientAuth,
            },
          })
        : await this.eccProvider.createCsr({
            keyPair: options.keyPair.keyPair,
            subject: {
              commonName: options.subject.commonName,
              countryName: options.subject.countryName,
              stateOrProvinceName: options.subject.stateOrProvinceName,
              localityName: options.subject.localityName,
              organizationName: options.subject.organizationName,
              organizationalUnitName: options.subject.organizationalUnitName,
            },
            sanDnsNames,
            sanIpAddresses,
            sanEmails,
            extensions: {
              serverAuth: options.extensions?.serverAuth,
              clientAuth: options.extensions?.clientAuth,
            },
          });

    return csrResult;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // File Operations
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Save a Private Key to disk with secure permissions (400)
   */
  public async savePrivateKey(
    filePath: string,
    key: forge.pki.PrivateKey | string,
    encoding: 'pem' | 'der' = 'pem'
  ): Promise<void> {
    let content: string | Buffer;

    if (typeof key === 'string') {
      // Assume PEM string provided
      if (encoding === 'der') {
        // Convert PEM string to DER
        const privateKey = forge.pki.privateKeyFromPem(key);
        const asn1 = forge.pki.privateKeyToAsn1(privateKey);
        const der = forge.asn1.toDer(asn1).getBytes();
        content = Buffer.from(der, 'binary');
      } else {
        content = key;
      }
    } else {
      // forge.pki.PrivateKey object (RSA)
      if (encoding === 'der') {
        const asn1 = forge.pki.privateKeyToAsn1(key);
        const der = forge.asn1.toDer(asn1).getBytes();
        content = Buffer.from(der, 'binary');
      } else {
        content = forge.pki.privateKeyToPem(key);
      }
    }

    await this.saveFile(filePath, content, FILE_PERMISSIONS.PRIVATE_KEY);
    logger.debug(`Private key saved to ${filePath} (mode 400, ${encoding.toUpperCase()})`);
  }

  /**
   * Save a Public Key / Certificate / CSR to disk with read-only permissions (444)
   */
  public async savePublicDoc(filePath: string, content: string | Buffer): Promise<void> {
    await this.saveFile(filePath, content, FILE_PERMISSIONS.PUBLIC_DOC);
    logger.debug(`Public document saved to ${filePath} (mode 444)`);
  }

  private async saveFile(filePath: string, content: string | Buffer, mode: number): Promise<void> {
    const dir = path.dirname(filePath);
    ensureDir(dir);
    await fs.writeFile(filePath, content, {
      mode,
      encoding: typeof content === 'string' ? 'utf8' : undefined,
    });
  }

  /**
   * Load a Private Key from a file (PEM format).
   * @param filePath - Path to the PEM-encoded private key file
   * @returns Parsed private key object
   * @throws {Error} If file does not exist
   * @throws {Error} If file cannot be read or parsed as PEM
   */
  public loadPrivateKey(filePath: string): forge.pki.PrivateKey {
    if (!fileExists(filePath)) {
      throw new Error(`Private key file not found: ${filePath}`);
    }
    const pem = readTextFile(filePath);
    return forge.pki.privateKeyFromPem(pem);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SAN Parsing Helpers
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Parse Subject Alternative Names into node-forge format.
   * Supports DNS, IP (v4/v6), URI, and EMAIL types.
   */
  private parseSANsForForge(sans: string[]): { type: number; value: string }[] {
    return sans.map((san) => this.parseSingleSAN(san));
  }

  /**
   * Parse a single SAN entry (e.g., "DNS:example.com", "IP:192.168.1.1").
   */
  private parseSingleSAN(san: string): { type: number; value: string } {
    const colonIndex = san.indexOf(':');
    const type = colonIndex > 0 ? san.substring(0, colonIndex) : 'DNS';
    const value = colonIndex > 0 ? san.substring(colonIndex + 1) : san;

    const sanTypeMap: Record<string, { type: number; transform?: (v: string) => string }> = {
      DNS: { type: SAN_TYPE.DNS },
      IP: { type: SAN_TYPE.IP, transform: (v) => this.parseIPToBytes(v) },
      URI: { type: SAN_TYPE.URI },
      EMAIL: { type: SAN_TYPE.EMAIL },
    };

    const mapping = sanTypeMap[type];
    if (mapping) {
      return { type: mapping.type, value: mapping.transform ? mapping.transform(value) : value };
    }
    // Fallback: treat as DNS if no recognized prefix
    return { type: SAN_TYPE.DNS, value: san };
  }

  /**
   * Convert an IP address (v4 or v6) to binary string for node-forge.
   * @param ip - IP address string (IPv4 or IPv6)
   * @returns Binary string representation for node-forge SAN
   * @throws {Error} If IP address is empty or invalid
   */
  private parseIPToBytes(ip: string): string {
    const value = ip.trim();
    if (value.length === 0 || !ipaddr.isValid(value)) {
      throw new Error(`Invalid IP address in SAN: ${ip}`);
    }

    const bytes = ipaddr.parse(value).toByteArray();
    return String.fromCharCode(...bytes);
  }
}
