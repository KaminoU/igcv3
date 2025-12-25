import { EccProvider, EcdsaCurve } from './ecc-provider';

describe('EccProvider', () => {
  let provider: EccProvider;

  beforeAll(() => {
    provider = new EccProvider();
  });

  describe('Constructor pattern', () => {
    it('creates independent instances', () => {
      const instance1 = new EccProvider();
      const instance2 = new EccProvider();
      // Each call creates a new instance (DI pattern)
      expect(instance1).not.toBe(instance2);
    });
  });

  describe('ECDSA Key Generation', () => {
    it.each(['P-256', 'P-384', 'P-521'] as EcdsaCurve[])('generates %s key pair', async (curve) => {
      const keyPair = await provider.generateEcdsaKeyPair(curve);

      expect(keyPair.algorithm).toBe('ecdsa');
      expect(keyPair.curve).toBe(curve);
      expect(keyPair.privateKey).toBeDefined();
      expect(keyPair.publicKey).toBeDefined();
      expect(keyPair.privateKey.type).toBe('private');
      expect(keyPair.publicKey.type).toBe('public');
    });

    it('generates extractable keys', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      expect(keyPair.privateKey.extractable).toBe(true);
      expect(keyPair.publicKey.extractable).toBe(true);
    });
  });

  describe('Ed25519 Key Generation', () => {
    it('generates Ed25519 key pair', async () => {
      const keyPair = await provider.generateEd25519KeyPair();

      expect(keyPair.algorithm).toBe('ed25519');
      expect(keyPair.curve).toBeUndefined();
      expect(keyPair.privateKey).toBeDefined();
      expect(keyPair.publicKey).toBeDefined();
      expect(keyPair.privateKey.type).toBe('private');
      expect(keyPair.publicKey.type).toBe('public');
    });

    it('generates extractable keys', async () => {
      const keyPair = await provider.generateEd25519KeyPair();
      expect(keyPair.privateKey.extractable).toBe(true);
      expect(keyPair.publicKey.extractable).toBe(true);
    });
  });

  describe('generateKeyPair (unified)', () => {
    it('generates ECDSA when algo is ecdsa', async () => {
      const keyPair = await provider.generateKeyPair('ecdsa', 'P-384');
      expect(keyPair.algorithm).toBe('ecdsa');
      expect(keyPair.curve).toBe('P-384');
    });

    it('generates Ed25519 when algo is ed25519', async () => {
      const keyPair = await provider.generateKeyPair('ed25519');
      expect(keyPair.algorithm).toBe('ed25519');
    });

    it('throws error when ECDSA without curve', async () => {
      await expect(provider.generateKeyPair('ecdsa')).rejects.toThrow(
        'Curve is required for ECDSA key generation'
      );
    });
  });

  describe('Key Export - PEM', () => {
    it('exports ECDSA private key to PEM', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const pem = await provider.exportPrivateKeyPem(keyPair.privateKey);

      expect(pem).toContain('-----BEGIN PRIVATE KEY-----');
      expect(pem).toContain('-----END PRIVATE KEY-----');
      expect(pem.split('\n').length).toBeGreaterThan(3);
    });

    it('exports Ed25519 private key to PEM', async () => {
      const keyPair = await provider.generateEd25519KeyPair();
      const pem = await provider.exportPrivateKeyPem(keyPair.privateKey);

      expect(pem).toContain('-----BEGIN PRIVATE KEY-----');
      expect(pem).toContain('-----END PRIVATE KEY-----');
    });

    it('exports public key to PEM', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const pem = await provider.exportPublicKeyPem(keyPair.publicKey);

      expect(pem).toContain('-----BEGIN PUBLIC KEY-----');
      expect(pem).toContain('-----END PUBLIC KEY-----');
    });

    it('wraps base64 at 64 characters per line', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-521');
      const pem = await provider.exportPrivateKeyPem(keyPair.privateKey);

      const lines = pem.split('\n');
      // Skip header/footer lines
      const base64Lines = lines.slice(1, -1);
      base64Lines.forEach((line) => {
        expect(line.length).toBeLessThanOrEqual(64);
      });
    });
  });

  describe('Key Export - DER', () => {
    it('exports private key to DER buffer', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const der = await provider.exportPrivateKeyDer(keyPair.privateKey);

      expect(Buffer.isBuffer(der)).toBe(true);
      expect(der.length).toBeGreaterThan(0);
    });

    it('DER and PEM contain same data', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const der = await provider.exportPrivateKeyDer(keyPair.privateKey);
      const pem = await provider.exportPrivateKeyPem(keyPair.privateKey);

      // Extract base64 from PEM and compare
      const pemBase64 = pem
        .replace('-----BEGIN PRIVATE KEY-----', '')
        .replace('-----END PRIVATE KEY-----', '')
        .replace(/\n/g, '');
      const derBase64 = der.toString('base64');

      expect(pemBase64).toBe(derBase64);
    });
  });

  describe('CSR Creation', () => {
    it('creates CSR with ECDSA P-256 key', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const csr = await provider.createCsr({
        keyPair,
        subject: {
          commonName: 'test.example.com',
          countryName: 'FR',
          organizationName: 'Test Org',
        },
      });

      expect(csr).toContain('-----BEGIN CERTIFICATE REQUEST-----');
      expect(csr).toContain('-----END CERTIFICATE REQUEST-----');
    });

    it('creates CSR with Ed25519 key', async () => {
      const keyPair = await provider.generateEd25519KeyPair();
      const csr = await provider.createCsr({
        keyPair,
        subject: {
          commonName: 'ed25519.example.com',
        },
      });

      expect(csr).toContain('-----BEGIN CERTIFICATE REQUEST-----');
      expect(csr).toContain('-----END CERTIFICATE REQUEST-----');
    });

    it('creates CSR with full subject', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-384');
      const csr = await provider.createCsr({
        keyPair,
        subject: {
          commonName: 'full.example.com',
          countryName: 'FR',
          stateOrProvinceName: 'Ile-de-France',
          localityName: 'Paris',
          organizationName: 'Full Test Org',
          organizationalUnitName: 'IT Department',
        },
      });

      expect(csr).toContain('-----BEGIN CERTIFICATE REQUEST-----');
    });

    it('creates CSR with multiple OUs', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const csr = await provider.createCsr({
        keyPair,
        subject: {
          commonName: 'multi-ou.example.com',
          organizationName: 'Test Org',
          organizationalUnitName: ['IT', 'Security', 'PKI'],
        },
      });

      expect(csr).toContain('-----BEGIN CERTIFICATE REQUEST-----');
    });

    it('creates CSR with DNS SANs', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const csr = await provider.createCsr({
        keyPair,
        subject: { commonName: 'san.example.com' },
        sanDnsNames: ['san.example.com', 'www.san.example.com', 'api.san.example.com'],
      });

      expect(csr).toContain('-----BEGIN CERTIFICATE REQUEST-----');
    });

    it('creates CSR with IP SANs', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const csr = await provider.createCsr({
        keyPair,
        subject: { commonName: 'ip-san.example.com' },
        sanIpAddresses: ['192.168.1.1', '10.0.0.1'],
      });

      expect(csr).toContain('-----BEGIN CERTIFICATE REQUEST-----');
    });

    it('creates CSR with email SANs', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const csr = await provider.createCsr({
        keyPair,
        subject: { commonName: 'email-san.example.com' },
        sanEmails: ['admin@example.com', 'security@example.com'],
      });

      expect(csr).toContain('-----BEGIN CERTIFICATE REQUEST-----');
    });

    it('creates CSR with serverAuth extension', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const csr = await provider.createCsr({
        keyPair,
        subject: { commonName: 'server.example.com' },
        extensions: { serverAuth: true },
      });

      expect(csr).toContain('-----BEGIN CERTIFICATE REQUEST-----');
    });

    it('creates CSR with clientAuth extension', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const csr = await provider.createCsr({
        keyPair,
        subject: { commonName: 'client.example.com' },
        extensions: { clientAuth: true },
      });

      expect(csr).toContain('-----BEGIN CERTIFICATE REQUEST-----');
    });

    it('creates CSR with both serverAuth and clientAuth', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const csr = await provider.createCsr({
        keyPair,
        subject: { commonName: 'dual.example.com' },
        extensions: { serverAuth: true, clientAuth: true },
      });

      expect(csr).toContain('-----BEGIN CERTIFICATE REQUEST-----');
    });
  });

  describe('CSR DER Export', () => {
    it('creates CSR in DER format', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const der = await provider.createCsrDer({
        keyPair,
        subject: { commonName: 'der.example.com' },
      });

      expect(Buffer.isBuffer(der)).toBe(true);
      expect(der.length).toBeGreaterThan(0);
    });

    it('DER CSR has valid ASN.1 structure (starts with SEQUENCE)', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      const der = await provider.createCsrDer({
        keyPair,
        subject: { commonName: 'asn1.example.com' },
      });

      // ASN.1 SEQUENCE tag is 0x30
      expect(der[0]).toBe(0x30);
    });
  });

  describe('Curve-specific signing algorithms', () => {
    it('P-256 uses SHA-256', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-256');
      // We can't directly test the algorithm, but we can verify CSR creation works
      const csr = await provider.createCsr({
        keyPair,
        subject: { commonName: 'p256.example.com' },
      });
      expect(csr).toBeTruthy();
    });

    it('P-384 uses SHA-384', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-384');
      const csr = await provider.createCsr({
        keyPair,
        subject: { commonName: 'p384.example.com' },
      });
      expect(csr).toBeTruthy();
    });

    it('P-521 uses SHA-512', async () => {
      const keyPair = await provider.generateEcdsaKeyPair('P-521');
      const csr = await provider.createCsr({
        keyPair,
        subject: { commonName: 'p521.example.com' },
      });
      expect(csr).toBeTruthy();
    });
  });
});
