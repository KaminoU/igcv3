import { AppConfig } from './schema';

export const DEFAULT_CONFIG: AppConfig = {
  logging: {
    level: 'info',
    showIcons: true,
    showTimestamp: false,
    timestampFormat: 'yyyy-MM-dd HH:mm:ss',
    showPid: false,
  },
  ui: {
    clearOnBanner: true,
    showBanner: true,
    serialFormat: 'colon',
  },
  limits: {
    maxCertDownloadBytes: 2 * 1024 * 1024,
    tlsConnectTimeoutMs: 10000,
    maxChainDepth: 5,
    aiaStopOnRepeatedUrl: true,
  },
  pki: {
    defaults: {
      countryName: 'FR',
      stateOrProvinceName: 'Ile-de-France',
      localityName: 'Paris',
      organizationName: 'My Super Company',
      organizationalUnitName: 'IT',
      validityDays: 365,
      preset: 'web-simple',
    },
    keys: {
      algo: 'rsa',
      size: 2048,
      encoding: 'pem',
    },
    csr: {
      signature: 'sha256',
      encoding: 'pem',
    },
    interactive: true,
  },
  storage: {
    paths: {
      output: './certs',
      archive: './archive',
      allowedOutputDirs: ['./certs', './pki', './out', './tests'],
    },
    filename: {
      format: '{{COMMON_NAME}}_{{TIMESTAMP}}',
      timestampFormat: 'yyyyMMdd_HHmmss',
    },
    conflict: {
      strategy: 'archive',
      archiveFormat: '{{FILENAME}}{{EXTENSION}}.{{TIMESTAMP}}.bak',
    },
  },
  presets: {
    'web-standard': {
      description: 'Standard Web Server (1 Year, New Key)',
      organizationalUnitName: 'Web Services',
      subjectAltName: {
        templates: ['DNS:{{COMMON_NAME}}', 'DNS:www.{{COMMON_NAME}}'],
      },
    },
    'web-modern': {
      description: 'Modern Web Server (ECDSA P-256, 1 Year)',
      validityDays: 365,
      organizationalUnitName: 'Web Services',
      keys: {
        algo: 'ecdsa',
        curve: 'P-256',
      },
      subjectAltName: {
        templates: ['DNS:{{COMMON_NAME}}', 'DNS:www.{{COMMON_NAME}}'],
      },
    },
    'web-renewal': {
      description: 'Renew Web Server (Reuse Existing Key)',
      organizationalUnitName: 'Web Services',
      variables: {
        key: {
          type: 'input',
          message: 'Path to existing Private Key',
          validate: '.+',
        },
      },
      subjectAltName: {
        templates: ['DNS:{{COMMON_NAME}}', 'DNS:www.{{COMMON_NAME}}'],
      },
    },
    'internal-service': {
      description: 'Internal Service (mTLS, 90 Days)',
      validityDays: 90,
      organizationalUnitName: 'Internal Infrastructure',
      extensions: {
        serverAuth: true,
        clientAuth: true,
      },
      subjectAltName: {
        templates: ['DNS:{{COMMON_NAME}}', 'DNS:{{COMMON_NAME}}.internal', 'DNS:localhost'],
      },
    },
    'vpn-user': {
      description: 'User Identity / VPN (Client Auth)',
      validityDays: 365,
      organizationalUnitName: 'Remote Access',
      extensions: {
        serverAuth: false,
        clientAuth: true,
      },
      subjectAltName: {
        templates: [],
      },
    },
    machine: {
      description: 'Machine Certificate',
      validityDays: 730,
      organizationalUnitName: [
        '00000000000000000000000000000001',
        '00000000000000000000000000000002',
        '{{PROJECT}}-{{ENV}}',
      ],
      variables: {
        PROJECT: {
          type: 'input',
          message: 'Project Name',
        },
        ENV: {
          type: 'list',
          message: 'Environment',
          choices: ['dev', 'qa', 'prod'],
        },
        IP_ADDRESS: {
          type: 'input',
          message: 'IP Address for SAN',
          validate:
            '^((25[0-5]|(2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\\.){3}(25[0-5]|(2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9]))|([0-9a-fA-F]{1,4}:){1,7}:|:((:[0-9a-fA-F]{1,4}){1,7}|:)|([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4})$',
        },
      },
      subjectAltName: {
        templates: ['DNS:{{COMMON_NAME}}', 'DNS:{{COMMON_NAME}}.private', 'IP:{{IP_ADDRESS}}'],
      },
    },
  },
};
