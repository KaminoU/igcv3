import {
  AppConfigSchema,
  ConfigLoggingSchema,
  ConfigPkiCsrSchema,
  ConfigPkiDefaultsSchema,
  ConfigPkiKeysSchema,
  ConfigPresetSchema,
} from './validation';

// ─────────────────────────────────────────────────────────────────────────────
// ConfigPkiDefaultsSchema
// ─────────────────────────────────────────────────────────────────────────────

describe('ConfigPkiDefaultsSchema', () => {
  const validDefaults = {
    countryName: 'FR',
    stateOrProvinceName: 'Ile-de-France',
    localityName: 'Paris',
    organizationName: 'Acme Corp',
    validityDays: 365,
  };

  it('accepts valid config', () => {
    const result = ConfigPkiDefaultsSchema.safeParse(validDefaults);
    expect(result.success).toBe(true);
  });

  it('accepts optional organizationalUnitName', () => {
    const result = ConfigPkiDefaultsSchema.safeParse({
      ...validDefaults,
      organizationalUnitName: 'IT Department',
    });
    expect(result.success).toBe(true);
  });

  it('accepts optional preset', () => {
    const result = ConfigPkiDefaultsSchema.safeParse({
      ...validDefaults,
      preset: 'server',
    });
    expect(result.success).toBe(true);
  });

  it('rejects missing countryName', () => {
    const { countryName: _countryName, ...withoutCountry } = validDefaults;
    const result = ConfigPkiDefaultsSchema.safeParse(withoutCountry);
    expect(result.success).toBe(false);
  });

  it('rejects missing organizationName', () => {
    const { organizationName: _organizationName, ...withoutOrg } = validDefaults;
    const result = ConfigPkiDefaultsSchema.safeParse(withoutOrg);
    expect(result.success).toBe(false);
  });

  it('rejects negative validityDays', () => {
    const result = ConfigPkiDefaultsSchema.safeParse({
      ...validDefaults,
      validityDays: -1,
    });
    expect(result.success).toBe(false);
  });

  it('rejects zero validityDays', () => {
    const result = ConfigPkiDefaultsSchema.safeParse({
      ...validDefaults,
      validityDays: 0,
    });
    expect(result.success).toBe(false);
  });

  it('rejects non-integer validityDays', () => {
    const result = ConfigPkiDefaultsSchema.safeParse({
      ...validDefaults,
      validityDays: 365.5,
    });
    expect(result.success).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ConfigPkiKeysSchema
// ─────────────────────────────────────────────────────────────────────────────

describe('ConfigPkiKeysSchema', () => {
  it('accepts valid RSA 2048 config', () => {
    const result = ConfigPkiKeysSchema.safeParse({
      algo: 'rsa',
      size: 2048,
      encoding: 'pem',
    });
    expect(result.success).toBe(true);
  });

  it('accepts valid RSA 4096 config', () => {
    const result = ConfigPkiKeysSchema.safeParse({
      algo: 'rsa',
      size: 4096,
      encoding: 'der',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid key size (1024)', () => {
    const result = ConfigPkiKeysSchema.safeParse({
      algo: 'rsa',
      size: 1024,
      encoding: 'pem',
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid algorithm', () => {
    const result = ConfigPkiKeysSchema.safeParse({
      algo: 'ecdsa',
      size: 2048,
      encoding: 'pem',
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid encoding', () => {
    const result = ConfigPkiKeysSchema.safeParse({
      algo: 'rsa',
      size: 2048,
      encoding: 'base64',
    });
    expect(result.success).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ConfigPkiCsrSchema
// ─────────────────────────────────────────────────────────────────────────────

describe('ConfigPkiCsrSchema', () => {
  it('accepts sha256 signature', () => {
    const result = ConfigPkiCsrSchema.safeParse({
      signature: 'sha256',
      encoding: 'pem',
    });
    expect(result.success).toBe(true);
  });

  it('accepts sha384 signature', () => {
    const result = ConfigPkiCsrSchema.safeParse({
      signature: 'sha384',
      encoding: 'der',
    });
    expect(result.success).toBe(true);
  });

  it('accepts sha512 signature', () => {
    const result = ConfigPkiCsrSchema.safeParse({
      signature: 'sha512',
      encoding: 'pem',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid signature algorithm', () => {
    const result = ConfigPkiCsrSchema.safeParse({
      signature: 'sha1',
      encoding: 'pem',
    });
    expect(result.success).toBe(false);
  });

  it('rejects md5 signature', () => {
    const result = ConfigPkiCsrSchema.safeParse({
      signature: 'md5',
      encoding: 'pem',
    });
    expect(result.success).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ConfigLoggingSchema
// ─────────────────────────────────────────────────────────────────────────────

describe('ConfigLoggingSchema', () => {
  const validLogging = {
    level: 'info' as const,
    showIcons: true,
    showTimestamp: false,
    timestampFormat: 'HH:mm:ss',
    showPid: false,
  };

  it('accepts valid logging config', () => {
    const result = ConfigLoggingSchema.safeParse(validLogging);
    expect(result.success).toBe(true);
  });

  it('accepts all valid log levels', () => {
    const levels = ['debug', 'info', 'warn', 'error', 'silent'] as const;
    levels.forEach((level) => {
      const result = ConfigLoggingSchema.safeParse({ ...validLogging, level });
      expect(result.success).toBe(true);
    });
  });

  it('rejects invalid log level', () => {
    const result = ConfigLoggingSchema.safeParse({
      ...validLogging,
      level: 'verbose',
    });
    expect(result.success).toBe(false);
  });

  it('accepts optional colors', () => {
    const result = ConfigLoggingSchema.safeParse({
      ...validLogging,
      colors: { debug: 'gray', info: 'blue' },
    });
    expect(result.success).toBe(true);
  });

  it('accepts optional icons', () => {
    const result = ConfigLoggingSchema.safeParse({
      ...validLogging,
      icons: { debug: '🐛', info: 'ℹ️' },
    });
    expect(result.success).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ConfigPresetSchema
// ─────────────────────────────────────────────────────────────────────────────

describe('ConfigPresetSchema', () => {
  it('accepts minimal preset', () => {
    const result = ConfigPresetSchema.safeParse({
      description: 'Test preset',
    });
    expect(result.success).toBe(true);
  });

  it('accepts preset with single OU', () => {
    const result = ConfigPresetSchema.safeParse({
      description: 'Server preset',
      organizationalUnitName: 'IT',
    });
    expect(result.success).toBe(true);
  });

  it('accepts preset with multiple OUs', () => {
    const result = ConfigPresetSchema.safeParse({
      description: 'Server preset',
      organizationalUnitName: ['IT', 'Security'],
    });
    expect(result.success).toBe(true);
  });

  it('accepts preset with extensions', () => {
    const result = ConfigPresetSchema.safeParse({
      description: 'Server preset',
      extensions: {
        serverAuth: true,
        clientAuth: false,
      },
    });
    expect(result.success).toBe(true);
  });

  it('accepts preset with variables', () => {
    const result = ConfigPresetSchema.safeParse({
      description: 'Dynamic preset',
      variables: {
        env: {
          type: 'list',
          message: 'Select environment',
          choices: ['dev', 'staging', 'prod'],
        },
      },
    });
    expect(result.success).toBe(true);
  });

  it('accepts preset with SAN templates', () => {
    const result = ConfigPresetSchema.safeParse({
      description: 'Server preset',
      subjectAltName: {
        templates: ['DNS:{{cn}}', 'DNS:www.{{cn}}'],
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects missing description', () => {
    const result = ConfigPresetSchema.safeParse({
      organizationalUnitName: 'IT',
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid variable type', () => {
    const result = ConfigPresetSchema.safeParse({
      description: 'Invalid',
      variables: {
        test: {
          type: 'checkbox', // Invalid type
          message: 'Test',
        },
      },
    });
    expect(result.success).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// AppConfigSchema (Integration)
// ─────────────────────────────────────────────────────────────────────────────

describe('AppConfigSchema', () => {
  const validConfig = {
    logging: {
      level: 'info' as const,
      showIcons: true,
      showTimestamp: false,
      timestampFormat: 'HH:mm:ss',
      showPid: false,
    },
    pki: {
      defaults: {
        countryName: 'FR',
        stateOrProvinceName: 'IDF',
        localityName: 'Paris',
        organizationName: 'Test',
        validityDays: 365,
      },
      keys: {
        algo: 'rsa' as const,
        size: 2048 as const,
        encoding: 'pem' as const,
      },
      csr: {
        signature: 'sha256' as const,
        encoding: 'pem' as const,
      },
      interactive: true,
      mergePresets: true,
    },
    storage: {
      paths: {
        output: './certs',
        archive: './certs/archive',
        allowedOutputDirs: ['./certs', './out'],
      },
      filename: {
        format: '{{cn}}.{{ext}}',
        timestampFormat: 'YYYYMMDD',
      },
      conflict: {
        strategy: 'archive' as const,
        archiveFormat: '{{name}}_{{timestamp}}.{{ext}}',
      },
    },
    presets: {
      server: {
        description: 'Server certificate',
      },
    },
  };

  it('accepts valid full config', () => {
    const result = AppConfigSchema.safeParse(validConfig);
    expect(result.success).toBe(true);
  });

  it('rejects config missing logging', () => {
    const { logging: _logging, ...withoutLogging } = validConfig;
    const result = AppConfigSchema.safeParse(withoutLogging);
    expect(result.success).toBe(false);
  });

  it('rejects config missing pki', () => {
    const { pki: _pki, ...withoutPki } = validConfig;
    const result = AppConfigSchema.safeParse(withoutPki);
    expect(result.success).toBe(false);
  });

  it('rejects config missing storage', () => {
    const { storage: _storage, ...withoutStorage } = validConfig;
    const result = AppConfigSchema.safeParse(withoutStorage);
    expect(result.success).toBe(false);
  });

  it('rejects config missing presets', () => {
    const { presets: _presets, ...withoutPresets } = validConfig;
    const result = AppConfigSchema.safeParse(withoutPresets);
    expect(result.success).toBe(false);
  });

  it('accepts optional ui config', () => {
    const result = AppConfigSchema.safeParse({
      ...validConfig,
      ui: {
        clearOnBanner: true,
        showBanner: true,
      },
    });
    expect(result.success).toBe(true);
  });

  it('accepts optional limits config', () => {
    const result = AppConfigSchema.safeParse({
      ...validConfig,
      limits: {
        maxCertDownloadBytes: 2 * 1024 * 1024,
        tlsConnectTimeoutMs: 10000,
        maxChainDepth: 5,
        aiaStopOnRepeatedUrl: true,
      },
    });
    expect(result.success).toBe(true);
  });
});
