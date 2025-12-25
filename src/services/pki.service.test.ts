import fs from 'fs';
import * as fsPromises from 'fs/promises';
import forge from 'node-forge';
import path from 'path';
import * as fileUtils from '../utils/file';
import { EccProvider } from './ecc-provider';
import { PkiService } from './pki.service';

jest.mock('fs/promises', () => {
  const writeFile = jest.fn();
  return {
    __esModule: true,
    default: { writeFile },
    writeFile,
  };
});

describe('PkiService', () => {
  // Create service with injected dependencies
  const eccProvider = new EccProvider();
  const service = new PkiService(eccProvider);
  const testDir = path.join(__dirname, '../../tmp/test-pki');

  beforeAll(() => {
    fileUtils.ensureDir(testDir);
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    // Cleanup
    if (fileUtils.fileExists(testDir)) {
      try {
        fs.rmSync(testDir, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup (e.g., OneDrive locks on Windows)
      }
    }
  });

  it('should generate an RSA key pair', async () => {
    const keypair = await service.generateKeyPair({ algo: 'rsa', size: 2048 });
    expect(keypair.type).toBe('rsa');
    if (keypair.type === 'rsa') {
      expect(keypair.privateKey).toBeDefined();
      expect(keypair.publicKey).toBeDefined();
    }
    expect(keypair.privateKeyPem).toContain('BEGIN');
    expect(keypair.publicKeyPem).toContain('BEGIN PUBLIC KEY');
  }, 10000);

  it('should generate an ECDSA key pair (P-256)', async () => {
    const keypair = await service.generateKeyPair({ algo: 'ecdsa', curve: 'P-256' });
    expect(keypair.type).toBe('ecdsa');
    expect(keypair.privateKeyPem).toContain('BEGIN PRIVATE KEY');
    expect(keypair.publicKeyPem).toContain('BEGIN PUBLIC KEY');
  });

  it('should generate an ECDSA key pair (P-384)', async () => {
    const keypair = await service.generateKeyPair({ algo: 'ecdsa', curve: 'P-384' });
    expect(keypair.type).toBe('ecdsa');
    expect(keypair.privateKeyPem).toContain('BEGIN PRIVATE KEY');
    expect(keypair.publicKeyPem).toContain('BEGIN PUBLIC KEY');
  });

  it('should generate an ECDSA key pair (P-521)', async () => {
    const keypair = await service.generateKeyPair({ algo: 'ecdsa', curve: 'P-521' });
    expect(keypair.type).toBe('ecdsa');
    expect(keypair.privateKeyPem).toContain('BEGIN PRIVATE KEY');
    expect(keypair.publicKeyPem).toContain('BEGIN PUBLIC KEY');
  });

  it('should generate an Ed25519 key pair', async () => {
    const keypair = await service.generateKeyPair({ algo: 'ed25519' });
    expect(keypair.type).toBe('ed25519');
    expect(keypair.privateKeyPem).toContain('BEGIN PRIVATE KEY');
    expect(keypair.publicKeyPem).toContain('BEGIN PUBLIC KEY');
  });

  it('should save private key with 400 permissions', async () => {
    const filePath = path.join(testDir, 'test.key');
    const content = 'FAKE PRIVATE KEY';

    const writeSpy = fsPromises.writeFile as jest.Mock;
    writeSpy.mockResolvedValue(undefined);
    const ensureDirSpy = jest.spyOn(fileUtils, 'ensureDir');

    await service.savePrivateKey(filePath, content);

    expect(ensureDirSpy).toHaveBeenCalledWith(path.dirname(filePath));
    expect(writeSpy).toHaveBeenCalledWith(
      filePath,
      content,
      expect.objectContaining({ mode: fileUtils.FILE_PERMISSIONS.PRIVATE_KEY, encoding: 'utf8' })
    );

    ensureDirSpy.mockRestore();
  });

  it('should save public doc with 444 permissions', async () => {
    const filePath = path.join(testDir, 'test.crt');
    const content = 'FAKE CERT';

    const writeSpy = fsPromises.writeFile as jest.Mock;
    writeSpy.mockResolvedValue(undefined);
    const ensureDirSpy = jest.spyOn(fileUtils, 'ensureDir');

    await service.savePublicDoc(filePath, content);

    expect(ensureDirSpy).toHaveBeenCalledWith(path.dirname(filePath));
    expect(writeSpy).toHaveBeenCalledWith(
      filePath,
      content,
      expect.objectContaining({ mode: fileUtils.FILE_PERMISSIONS.PUBLIC_DOC, encoding: 'utf8' })
    );

    ensureDirSpy.mockRestore();
  });

  it('should create a CSR with SHA-256 (default)', async () => {
    const keyPair = await service.generateKeyPair({ algo: 'rsa', size: 2048 });
    const subject = { commonName: 'test.example.com' };
    const csrPem = await service.createCsr({ keyPair, subject, signatureAlgo: 'sha256' });

    expect(typeof csrPem).toBe('string');
    expect(csrPem).toContain('BEGIN CERTIFICATE REQUEST');
  });

  it('should create a CSR with SHA-512', async () => {
    const keyPair = await service.generateKeyPair({ algo: 'rsa', size: 2048 });
    const subject = { commonName: 'test-sha512.example.com' };
    const csrPem = await service.createCsr({ keyPair, subject, signatureAlgo: 'sha512' });

    expect(typeof csrPem).toBe('string');
    expect(csrPem).toContain('BEGIN CERTIFICATE REQUEST');
  });

  it('should create a CSR with DER encoding', async () => {
    const keyPair = await service.generateKeyPair({ algo: 'rsa', size: 2048 });
    const subject = { commonName: 'test-der.example.com' };
    const csrDer = await service.createCsr({ keyPair, subject, encoding: 'der' });

    expect(Buffer.isBuffer(csrDer)).toBe(true);
    // DER should not contain PEM header
    expect(csrDer.toString()).not.toContain('BEGIN CERTIFICATE REQUEST');
  });

  it('should create an ECC CSR with DER encoding', async () => {
    const keyPair = await service.generateKeyPair({ algo: 'ecdsa', curve: 'P-256' });
    const subject = { commonName: 'test-ecdsa-der.example.com' };
    const csrDer = await service.createCsr({ keyPair, subject, encoding: 'der' });

    expect(Buffer.isBuffer(csrDer)).toBe(true);
  });

  it('should throw on invalid IP SAN', async () => {
    const keyPair = await service.generateKeyPair({ algo: 'rsa', size: 2048 });
    const subject = { commonName: 'invalid-san.example.com' };
    const extensions = { subjectAltName: ['IP:not-an-ip'] };

    expect(() => service.createRsaCsr({ keyPair, subject, extensions })).toThrow(
      'Invalid IP address'
    );
  });

  it('should reject non-RSA key pair in createRsaCsr', async () => {
    const keyPair = await service.generateKeyPair({ algo: 'ecdsa', curve: 'P-256' });
    const subject = { commonName: 'wrong-key.example.com' };

    expect(() => service.createRsaCsr({ keyPair, subject })).toThrow(
      'createRsaCsr requires an RSA key pair'
    );
  });

  it('should load an existing private key', async () => {
    const keyPair = await service.generateKeyPair({ algo: 'rsa', size: 2048 });
    const filePath = path.join(testDir, 'load-test.key');
    const fileExistsSpy = jest.spyOn(fileUtils, 'fileExists').mockReturnValue(true);
    const readTextFileSpy = jest
      .spyOn(fileUtils, 'readTextFile')
      .mockReturnValue(keyPair.privateKeyPem);

    const loadedKey = service.loadPrivateKey(filePath) as forge.pki.rsa.PrivateKey;
    expect(loadedKey).toBeDefined();
    // Check if it can sign (basic validation that it is a key)
    const md = forge.md.sha256.create();
    md.update('test', 'utf8');
    const signature = loadedKey.sign(md);
    expect(signature).toBeDefined();

    fileExistsSpy.mockRestore();
    readTextFileSpy.mockRestore();
  });

  it('should throw error if private key file does not exist', () => {
    const filePath = path.join(testDir, 'non-existent.key');
    expect(() => service.loadPrivateKey(filePath)).toThrow('Private key file not found');
  });

  it('should correctly encode IPv6 SANs in CSR', async () => {
    const keyPair = await service.generateKeyPair({ algo: 'rsa', size: 2048 });
    const subject = { commonName: 'ipv6.example.com' };
    const extensions = {
      subjectAltName: ['IP:2001:db8::1', 'IP:127.0.0.1', 'DNS:localhost'],
    };

    const csrPem = await service.createCsr({ keyPair, subject, extensions });
    expect(typeof csrPem).toBe('string');

    // Parse back to verify structure
    const csr = forge.pki.certificationRequestFromPem(csrPem as string);
    const extensionRequest = csr.getAttribute({ name: 'extensionRequest' });
    expect(extensionRequest).toBeDefined();

    // Verify subjectAltName extension exists
    // Note: node-forge types for extensions are a bit loose, we cast to unknown then to expected shape
    const extensionsList = (extensionRequest as unknown as { extensions: { name: string }[] })
      .extensions;
    const sanExtension = extensionsList?.find((ext) => ext.name === 'subjectAltName');
    expect(sanExtension).toBeDefined();

    const altNames = (sanExtension as unknown as { altNames?: { type: number; value: string }[] })
      .altNames;
    expect(Array.isArray(altNames)).toBe(true);

    const ipAltNames = (altNames || []).filter((a) => a.type === 7).map((a) => a.value);
    expect(ipAltNames.some((v) => v.length === 16)).toBe(true); // IPv6
    expect(ipAltNames.some((v) => v.length === 4)).toBe(true); // IPv4
  });

  it('should handle complex IPv6 addresses in SANs', async () => {
    const keyPair = await service.generateKeyPair({ algo: 'rsa', size: 2048 });
    const subject = { commonName: 'complex-ipv6.example.com' };
    // Test full expansion and compression
    const extensions = {
      subjectAltName: ['IP:fe80::1ff:fe23:4567:890a', 'IP:0000:0000:0000:0000:0000:0000:0000:0001'],
    };

    const csrPem = await service.createCsr({ keyPair, subject, extensions });
    expect(typeof csrPem).toBe('string');

    const csr = forge.pki.certificationRequestFromPem(csrPem as string);
    const extensionRequest = csr.getAttribute({ name: 'extensionRequest' });
    expect(extensionRequest).toBeDefined();

    const extensionsList = (extensionRequest as unknown as { extensions: { name: string }[] })
      .extensions;
    const sanExtension = extensionsList?.find((ext) => ext.name === 'subjectAltName');
    expect(sanExtension).toBeDefined();

    const altNames = (sanExtension as unknown as { altNames?: { type: number; value: string }[] })
      .altNames;
    expect(Array.isArray(altNames)).toBe(true);

    const ipAltNames = (altNames || []).filter((a) => a.type === 7).map((a) => a.value);
    expect(ipAltNames.length).toBe(2);
    expect(ipAltNames.every((v) => v.length === 16)).toBe(true);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // DI pattern tests
  // ─────────────────────────────────────────────────────────────────────────────

  describe('Dependency Injection pattern', () => {
    it('creates independent instances with injected dependencies', () => {
      const ecc1 = new EccProvider();
      const ecc2 = new EccProvider();
      const instance1 = new PkiService(ecc1);
      const instance2 = new PkiService(ecc2);

      // Each call creates a new instance (DI pattern)
      expect(instance1).not.toBe(instance2);
    });

    it('uses the injected EccProvider', async () => {
      const ecc = new EccProvider();
      const pki = new PkiService(ecc);

      // Generate ECDSA key pair - this uses the injected EccProvider
      const keyPair = await pki.generateKeyPair({ algo: 'ecdsa', curve: 'P-256' });
      expect(keyPair.type).toBe('ecdsa');
    });
  });
});
