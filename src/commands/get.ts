/**
 * Get command - Fetch certificates from remote servers.
 *
 * @remarks
 * This command uses the DI container for configuration access.
 *
 * @module commands/get
 */

import { Command } from 'commander';
import http from 'http';
import https from 'https';
import inquirer from 'inquirer';
import forge from 'node-forge';
import tls, { PeerCertificate } from 'tls';
import { URL } from 'url';
import { OID_AIA, OID_CA_ISSUERS, RESOURCE_LIMITS, SAN_TYPE } from '../config/constants';
import type { AppConfig } from '../config/schema';
import type { ConfigService } from '../config/service';
import { getErrorMessage } from '../utils/errors';
import { formatFileSize, writeBinaryFile, writeTextFile } from '../utils/file';
import { handleEscInterrupt } from '../utils/interrupted-prompt';
import { bufferToPem, inferFormatFromExtension, pemToDer } from '../utils/formatting';
import { logger } from '../utils/logger';
import { resolveOutputPath } from '../utils/output-path';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

interface CertInfo {
  subject: string;
  issuer: string;
  validFrom: string;
  validTo: string;
  raw: Buffer;
  infoAccess?: Record<string, string[] | undefined>;
}

interface ParsedCaResult {
  subject: string;
  nextAiaUrl?: string;
  pem: string;
}

export interface GetCommandDeps {
  configService: ConfigService;
}

// ─────────────────────────────────────────────────────────────────────────────
// Command Definition
// ─────────────────────────────────────────────────────────────────────────────

export const getCommand = new Command('get')
  .description('Get a certificate from a remote server')
  .argument(
    '[url]',
    'URL or Hostname to get certificate from (e.g. google.com or https://google.com)'
  )
  .option('--port <number>', 'Port number (default: 443). Cannot be combined with host:port')
  .option('--out <path>', 'Output directory or file path (default: ./certs from config)')
  .option('--chain', 'Try to download the full chain via AIA')
  .action(async (urlStr, options) => {
    await runGet(urlStr, options);
  });

// ─────────────────────────────────────────────────────────────────────────────
// Network Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Download a certificate from an HTTP/HTTPS URL.
 */
const downloadCert = (url: string, config: AppConfig): Promise<Buffer> => {
  return new Promise((resolve, reject) => {
    const maxBytes = config.limits.maxCertDownloadBytes;

    let settled = false;
    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      fn();
    };

    const client = url.startsWith('https') ? https : http;
    client
      .get(url, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          settle(() => reject(new Error(`Failed to download certificate: ${res.statusCode}`)));
          return;
        }
        const chunks: Buffer[] = [];
        let totalSize = 0;

        res.on('data', (chunk: Buffer) => {
          totalSize += chunk.length;
          if (totalSize > maxBytes) {
            res.destroy();
            const message =
              `Downloaded certificate payload exceeded limit ` +
              `(limits.maxCertDownloadBytes=${maxBytes} bytes / ${formatFileSize(maxBytes)}). ` +
              `URL: ${url}. ` +
              `Received >${formatFileSize(totalSize)}. ` +
              `Increase 'limits.maxCertDownloadBytes' in igcv3.conf.yml if needed.`;
            settle(() => reject(new Error(message)));
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => settle(() => resolve(Buffer.concat(chunks))));
        res.on('error', (err) => settle(() => reject(err)));
      })
      .on('error', (err) => settle(() => reject(err)));
  });
};

/**
 * Connect to a TLS server and retrieve its certificate.
 * Uses raw TLS connection to support any TLS-enabled protocol (HTTPS, IMAPS, POP3S, LDAPS, etc.)
 */
const getCertificateFromUrl = (
  hostname: string,
  port: number,
  config: AppConfig
): Promise<CertInfo> => {
  return new Promise((resolve, reject) => {
    const timeoutMs = config.limits.tlsConnectTimeoutMs;

    const connectHost = stripIpv6Brackets(hostname);
    const servername = isIpLiteral(connectHost) ? undefined : connectHost;

    let settled = false;

    // Security Note: rejectUnauthorized is intentionally false because:
    // 1. This command's purpose is to inspect/download certificates from any server
    // 2. We need to retrieve certificates even from servers with expired, self-signed,
    //    or otherwise invalid certificates (common use case for debugging/inspection)
    // 3. The downloaded certificate is not trusted for any cryptographic operation;
    //    it's just saved to disk for the user to inspect or use elsewhere
    const socket = tls.connect(
      {
        host: connectHost,
        port,
        rejectUnauthorized: false,
        // Required for SNI (Server Name Indication)
        servername,
      },
      () => {
        try {
          const cert: PeerCertificate = socket.getPeerCertificate(true);

          if (!cert || !cert.raw) {
            settleReject(new Error('No certificate found'));
            return;
          }

          settleResolve({
            subject: cert.subject?.CN || 'Unknown',
            issuer: cert.issuer?.CN || 'Unknown',
            validFrom: cert.valid_from,
            validTo: cert.valid_to,
            raw: cert.raw,
            infoAccess: cert.infoAccess,
          });
        } catch (err: unknown) {
          settleReject(err);
        }
      }
    );

    const cleanup = (): void => {
      if (!socket.destroyed) socket.destroy();
    };

    function settleResolve(value: CertInfo): void {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    }

    function settleReject(err: unknown): void {
      if (settled) return;
      settled = true;
      cleanup();
      const error = err instanceof Error ? err : new Error(getErrorMessage(err));
      reject(error);
    }

    socket.on('error', (e) => settleReject(e));

    // Timeout
    socket.setTimeout(timeoutMs, () => {
      settleReject(new Error('Connection timeout'));
    });
  });
};

/**
 * Parsed target for `get`.
 */
export interface ParsedTarget {
  hostname: string;
  port?: number;
}

const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//;

/**
 * Parse and validate a port number string.
 * @param portStr - String representation of port number
 * @returns Validated port number
 * @throws {Error} If port is not a valid number between 1-65535
 */
const parsePortStrict = (portStr: string): number => {
  const port = parseInt(portStr, 10);
  if (!Number.isFinite(port) || port < 1 || port > 65535) {
    throw new Error('Invalid port number (expected 1-65535)');
  }
  return port;
};

const stripIpv6Brackets = (hostname: string): string => {
  const match = hostname.match(/^\[(.+)\]$/);
  const inside = match?.[1];
  return inside ?? hostname;
};

const isIpLiteral = (host: string): boolean => {
  // IPv6 contains ':'; IPv4 is dotted-decimal.
  if (host.includes(':')) return true;
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
};

const sanitizeHostnameForFilename = (hostname: string): string => {
  const stripped = stripIpv6Brackets(hostname);
  const base = stripped.includes(':') ? `ipv6-${stripped}` : stripped;

  const sanitized = base
    // Windows-invalid filename chars + ASCII control chars.
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return sanitized || 'certificate';
};

const parseUrlTarget = (input: string): ParsedTarget | undefined => {
  if (!SCHEME_RE.test(input)) return undefined;

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error('Invalid URL. Expected format: https://hostname[:port]/path');
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`Unsupported URL protocol: ${url.protocol}`);
  }

  if (!url.hostname) {
    throw new Error('URL must include a hostname');
  }

  return {
    hostname: url.hostname,
    port: url.port ? parsePortStrict(url.port) : undefined,
  };
};

const validateBareTarget = (input: string): void => {
  // Reject common URL-ish chars for bare inputs.
  if (/[\s/?#]/.test(input)) {
    throw new Error('Invalid hostname. Expected format: hostname, host:port, or [ipv6]:port');
  }
};

const parseBracketedIpv6Target = (input: string): ParsedTarget | undefined => {
  if (!input.startsWith('[')) return undefined;
  const match = input.match(/^\[(.+)\](?::(\d+))?$/);
  if (!match) {
    throw new Error('Invalid IPv6 hostname');
  }

  const inside = match[1];
  if (!inside) {
    throw new Error('Invalid IPv6 hostname');
  }

  const portStr = match[2];
  const port = portStr ? parsePortStrict(portStr) : undefined;
  return { hostname: `[${inside}]`, port };
};

const parseHostPortTarget = (input: string): ParsedTarget | undefined => {
  // host:port (single colon only; avoids ambiguity with IPv6)
  const firstColon = input.indexOf(':');
  if (firstColon === -1 || input.indexOf(':', firstColon + 1) !== -1) {
    return undefined;
  }

  const hostPart = input.slice(0, firstColon);
  const portPart = input.slice(firstColon + 1);
  if (hostPart && /^\d+$/.test(portPart)) {
    return { hostname: hostPart, port: parsePortStrict(portPart) };
  }

  return undefined;
};

/**
 * Parse a target string into hostname and optional port.
 * Supports multiple formats: bare hostname, host:port, URL, IPv6 with brackets.
 *
 * @param input - Target string (e.g., "example.com", "example.com:8443", "https://example.com")
 * @returns Parsed target with hostname and optional port
 * @throws {Error} If input is empty or invalid
 * @throws {Error} If URL protocol is not http/https
 * @throws {Error} If port number is invalid (not 1-65535)
 * @throws {Error} If IPv6 format is malformed
 *
 * @example
 * parseTarget('google.com')           // { hostname: 'google.com' }
 * parseTarget('google.com:443')       // { hostname: 'google.com', port: 443 }
 * parseTarget('https://google.com')   // { hostname: 'google.com' }
 * parseTarget('[::1]:8080')           // { hostname: '[::1]', port: 8080 }
 */
export const parseTarget = (input: string): ParsedTarget => {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Hostname is required');
  }

  const urlTarget = parseUrlTarget(trimmed);
  if (urlTarget) return urlTarget;

  validateBareTarget(trimmed);

  const ipv6Target = parseBracketedIpv6Target(trimmed);
  if (ipv6Target) return ipv6Target;

  const hostPortTarget = parseHostPortTarget(trimmed);
  if (hostPortTarget) return hostPortTarget;

  return { hostname: trimmed };
};

/**
 * Parse hostname from URL string (handles both bare hostnames and full URLs).
 * @param urlInput - A bare hostname or full URL
 * @returns The extracted hostname
 * @throws {Error} If input is empty, invalid, or uses unsupported protocol
 */
export const parseHostname = (urlInput: string): string => {
  return parseTarget(urlInput).hostname;
};

// ─────────────────────────────────────────────────────────────────────────────
// ASN.1 / AIA Parsing Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Safely extract string value from ASN.1 node.
 * Returns undefined if the value is not a string.
 */
const asn1ValueToString = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value;
  return undefined;
};

/**
 * Extract the CA Issuers URL from an AIA ASN.1 structure.
 */
const extractAiaUrlFromAsn1 = (aiaAsn1: forge.asn1.Asn1): string | undefined => {
  if (aiaAsn1.type !== forge.asn1.Type.SEQUENCE || !Array.isArray(aiaAsn1.value)) return undefined;

  for (const accessDesc of aiaAsn1.value) {
    if (
      accessDesc.type === forge.asn1.Type.SEQUENCE &&
      Array.isArray(accessDesc.value) &&
      accessDesc.value.length === 2
    ) {
      const method = accessDesc.value[0];
      const location = accessDesc.value[1];
      if (!method || !location) continue;
      const methodValue = asn1ValueToString(method.value);
      if (!methodValue) continue;
      const methodOid = forge.asn1.derToOid(methodValue);
      // SAN_TYPE.URI = IA5String (GeneralName choice for URI)
      if (methodOid === OID_CA_ISSUERS && location.type === SAN_TYPE.URI) {
        return asn1ValueToString(location.value);
      }
    }
  }
  return undefined;
};

/**
 * Extract AIA URL from a forge certificate object.
 */
const extractAiaFromCert = (cert: forge.pki.Certificate): string | undefined => {
  const aiaExt = cert.extensions.find((ext) => ext.id === OID_AIA);
  if (!aiaExt) return undefined;

  const asn1 = forge.asn1.fromDer(aiaExt.value);
  return extractAiaUrlFromAsn1(asn1);
};

/**
 * Extract AIA URL from raw ASN.1 when forge can't fully parse the cert (e.g. ECC).
 */
const extractAiaFromRawAsn1 = (caAsn1: forge.asn1.Asn1): string | undefined => {
  // TBSCertificate is the first element of the main SEQUENCE
  if (!Array.isArray(caAsn1.value) || !caAsn1.value[0]) return undefined;
  const tbs = caAsn1.value[0];
  if (!tbs?.value || !Array.isArray(tbs.value)) return undefined;

  // Extensions is usually the last element in TBS, tagged [3] (CONTEXT_SPECIFIC)
  const extensionsContainer = tbs.value.find(
    (v) => v.type === 3 && v.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC
  );

  if (!extensionsContainer?.value || !Array.isArray(extensionsContainer.value)) return undefined;

  // Extensions ::= SEQUENCE SIZE (1..MAX) OF Extension
  const extensionsSeq = extensionsContainer.value[0];
  if (!extensionsSeq?.value || !Array.isArray(extensionsSeq.value)) return undefined;

  // Find AIA extension by OID
  const aiaExtension = extensionsSeq.value.find((ext) => {
    if (ext.value && Array.isArray(ext.value) && ext.value[0]) {
      const oidValue = asn1ValueToString(ext.value[0].value);
      if (!oidValue) return false;
      const oid = forge.asn1.derToOid(oidValue);
      return oid === OID_AIA;
    }
    return false;
  });

  if (!aiaExtension || !Array.isArray(aiaExtension.value)) return undefined;

  // extnValue is the last element (OCTET STRING)
  const extValueOctet = aiaExtension.value[aiaExtension.value.length - 1];
  if (!extValueOctet) return undefined;
  const aiaDer = asn1ValueToString(extValueOctet.value);
  if (!aiaDer) return undefined;
  const aiaAsn1 = forge.asn1.fromDer(aiaDer);

  return extractAiaUrlFromAsn1(aiaAsn1);
};

/**
 * Get subject from certificate buffer using Node's crypto module.
 */
const getSubjectViaCrypto = async (buffer: Buffer): Promise<string> => {
  try {
    const { X509Certificate } = await import('crypto');
    const x509 = new X509Certificate(buffer);
    return x509.subject;
  } catch {
    return 'Unknown (Parse Error)';
  }
};

/**
 * Parse a downloaded CA certificate buffer and extract subject + next AIA URL.
 */
const parseCaCertificate = async (caBuffer: Buffer): Promise<ParsedCaResult> => {
  const pem = bufferToPem(caBuffer);
  let subject = 'Unknown (Parse Error)';
  let nextAiaUrl: string | undefined;

  try {
    const caAsn1 = forge.asn1.fromDer(forge.util.createBuffer(caBuffer.toString('binary')));

    // Try full parse first (works for RSA certs)
    try {
      const caCert = forge.pki.certificateFromAsn1(caAsn1);
      subject = caCert.subject.attributes.map((a) => a.value).join(', ');
      nextAiaUrl = extractAiaFromCert(caCert);
    } catch {
      // Full parse failed (likely ECC), try manual ASN.1 extraction
      nextAiaUrl = extractAiaFromRawAsn1(caAsn1);
      subject = await getSubjectViaCrypto(caBuffer);
    }
  } catch (e: unknown) {
    logger.debug(`Critical parse error: ${getErrorMessage(e)}`);
  }

  return { subject, nextAiaUrl, pem };
};

// ─────────────────────────────────────────────────────────────────────────────
// Chain Reconstruction - Security Guards
// ─────────────────────────────────────────────────────────────────────────────

/** OOM Safety: Hard-coded limits from centralized constants */
const CHAIN_LIMITS = {
  ABSOLUTE_MAX_DEPTH: RESOURCE_LIMITS.MAX_CHAIN_DEPTH,
  MAX_TOTAL_BYTES: RESOURCE_LIMITS.MAX_CHAIN_DOWNLOAD_SIZE,
  MAX_RECONSTRUCTION_TIME_MS: RESOURCE_LIMITS.CHAIN_TIMEOUT_MS,
} as const;

/**
 * Validate AIA URL has an acceptable protocol (HTTP or HTTPS).
 * Note: AIA URLs are commonly HTTP (not HTTPS) because:
 * 1. Certificates are cryptographically signed, ensuring integrity
 * 2. CA certificates are public data, no confidentiality needed
 * 3. HTTPS would create chicken-and-egg problem (need cert to download cert)
 */
const isValidAiaProtocol = (url: string): boolean => {
  return url.startsWith('https://') || url.startsWith('http://');
};

/**
 * Check if we've encountered this URL before (loop detection).
 * Returns true if the URL is a repeat (should stop), false otherwise.
 */
const isRepeatedAiaUrl = (
  url: string,
  visitedUrls: Set<string>,
  stopOnRepeatedUrl: boolean
): boolean => {
  if (!stopOnRepeatedUrl) return false;
  return visitedUrls.has(url);
};

/** Result of resource limit check */
interface ResourceLimitResult {
  exceeded: boolean;
  reason?: 'size' | 'timeout';
  message?: string;
}

/**
 * Check if resource limits (size or timeout) have been exceeded.
 */
const checkResourceLimits = (
  totalBytesDownloaded: number,
  startTime: number
): ResourceLimitResult => {
  if (totalBytesDownloaded > CHAIN_LIMITS.MAX_TOTAL_BYTES) {
    return {
      exceeded: true,
      reason: 'size',
      message:
        `Chain reconstruction stopped: total size limit exceeded ` +
        `(${formatFileSize(totalBytesDownloaded)} > ${formatFileSize(CHAIN_LIMITS.MAX_TOTAL_BYTES)})`,
    };
  }

  if (Date.now() - startTime >= CHAIN_LIMITS.MAX_RECONSTRUCTION_TIME_MS) {
    return {
      exceeded: true,
      reason: 'timeout',
      message: `Chain reconstruction stopped: timeout exceeded (${CHAIN_LIMITS.MAX_RECONSTRUCTION_TIME_MS / 1000}s)`,
    };
  }

  return { exceeded: false };
};

/**
 * Normalize an AIA URL for consistent comparison.
 */
const normalizeAiaUrl = (value: string): string => {
  const trimmed = value.trim();
  try {
    return new URL(trimmed).toString();
  } catch {
    return trimmed;
  }
};

/**
 * Conditional logger for chain reconstruction output.
 * Only logs when not in silent mode.
 */
const logChainProgress = (message: string, isSilent: boolean): void => {
  if (!isSilent) {
    logger.raw(message);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Chain Reconstruction - Main Logic
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Reconstruct the certificate chain by following AIA pointers.
 */
const reconstructChain = async (
  leafPem: string,
  config: AppConfig,
  initialInfoAccess?: Record<string, string[] | undefined>,
  isSilent = false
): Promise<string[]> => {
  const maxChainDepth = Math.min(config.limits.maxChainDepth, CHAIN_LIMITS.ABSOLUTE_MAX_DEPTH);
  const { aiaStopOnRepeatedUrl } = config.limits;

  const visitedIssuerUrls = new Set<string>();
  const chain: string[] = [leafPem];
  let currentInfoAccess = initialInfoAccess;
  let depth = 0;
  let totalBytesDownloaded = 0;
  const startTime = Date.now();

  logChainProgress(logger.heading('\n--- Chain Reconstruction (AIA) ---'), isSilent);

  while (depth < maxChainDepth) {
    // Check timeout at start of each iteration
    const resourceCheck = checkResourceLimits(totalBytesDownloaded, startTime);
    if (resourceCheck.exceeded && resourceCheck.reason === 'timeout') {
      break;
    }

    // Check if AIA info is available
    const issuerUrl = currentInfoAccess?.['CA Issuers - URI']?.[0];
    if (!issuerUrl) {
      logChainProgress(
        logger.muted(`  [Depth ${depth}] No 'CA Issuers - URI' found. End of chain discovery.`),
        isSilent
      );
      break;
    }

    const normalizedUrl = normalizeAiaUrl(issuerUrl);

    // Security: Loop detection
    if (isRepeatedAiaUrl(normalizedUrl, visitedIssuerUrls, aiaStopOnRepeatedUrl)) {
      logChainProgress(
        logger.style(
          `  [Depth ${depth}] Repeated issuer URL detected. Stopping chain reconstruction.`,
          { color: 'yellow' }
        ),
        isSilent
      );
      logger.warn(`AIA loop guard triggered (repeated URL): ${normalizedUrl}`);
      break;
    }
    visitedIssuerUrls.add(normalizedUrl);

    // Security: Protocol validation
    if (!isValidAiaProtocol(normalizedUrl)) {
      logger.warn(`Invalid AIA URL protocol: ${normalizedUrl}. Skipping.`);
      break;
    }

    logChainProgress(
      logger.muted(`  [Depth ${depth}] Found Parent CA URL: ${issuerUrl}`),
      isSilent
    );
    logger.debug(`Downloading CA from ${normalizedUrl}...`);

    try {
      const caBuffer = await downloadCert(normalizedUrl, config);
      totalBytesDownloaded += caBuffer.length;

      // Security: Size limit check
      const sizeCheck = checkResourceLimits(totalBytesDownloaded, startTime);
      if (sizeCheck.exceeded) {
        if (sizeCheck.message) logger.warn(sizeCheck.message);
        break;
      }

      const { subject, nextAiaUrl, pem } = await parseCaCertificate(caBuffer);
      logChainProgress(logger.style(`  ✔ Retrieved: ${subject}`, { color: 'green' }), isSilent);
      chain.push(pem);

      if (!nextAiaUrl) break;
      currentInfoAccess = { 'CA Issuers - URI': [nextAiaUrl] };
      depth++;
    } catch (e: unknown) {
      logger.warn(`Failed to download/process CA: ${e}`);
      break;
    }
  }

  // Final timeout check for logging
  const finalCheck = checkResourceLimits(totalBytesDownloaded, startTime);
  if (finalCheck.exceeded && finalCheck.reason === 'timeout' && finalCheck.message) {
    logger.warn(finalCheck.message);
  }

  return chain;
};

// ─────────────────────────────────────────────────────────────────────────────
// Interactive Prompts
// ─────────────────────────────────────────────────────────────────────────────

interface UrlAnswer {
  url: string;
}

interface PortAnswer {
  port: string;
}

interface ChainAnswer {
  chain: boolean;
}

/**
 * Prompt for URL if not provided.
 */
const promptForUrl = async (): Promise<string> => {
  const answer = await inquirer.prompt<UrlAnswer>([
    {
      type: 'input',
      name: 'url',
      message: 'Enter hostname or URL to get certificate from:',
      validate: (input: string) => {
        if (!input.trim()) return 'URL is required';
        return true;
      },
    },
  ]);
  return answer.url.trim();
};

/**
 * Prompt for port if in interactive mode.
 */
const promptForPort = async (): Promise<string> => {
  const answer = await inquirer.prompt<PortAnswer>([
    {
      type: 'input',
      name: 'port',
      message: 'Port number:',
      default: '443',
      validate: (input: string) => {
        const num = parseInt(input, 10);
        if (isNaN(num) || num < 1 || num > 65535) return 'Invalid port number';
        return true;
      },
    },
  ]);
  return answer.port;
};

/**
 * Prompt for chain download option.
 */
const promptForChain = async (): Promise<boolean> => {
  const answer = await inquirer.prompt<ChainAnswer>([
    {
      type: 'confirm',
      name: 'chain',
      message: 'Download full certificate chain via AIA?',
      default: false,
    },
  ]);
  return answer.chain;
};

// ─────────────────────────────────────────────────────────────────────────────
// Output Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Output format type for certificate saving.
 */
type OutputFormat = 'pem' | 'der';

/**
 * Result of output path resolution.
 */
interface OutputPathResult {
  filePath: string;
  format: OutputFormat;
}

/**
 * Determine output path and format based on options and config.
 * Auto-infers format from file extension (.der = DER, otherwise PEM).
 */
const getOutputFilePath = async (
  hostname: string,
  isChain: boolean,
  outOption: string | undefined,
  config: AppConfig
): Promise<OutputPathResult> => {
  const defaultOutputDir = config.storage?.paths?.output || './certs';
  const allowedDirs = config.storage.paths.allowedOutputDirs;

  // Check if user specified an output with .der extension
  const inferredFormat = outOption ? inferFormatFromExtension(outOption) : undefined;
  const format: OutputFormat = inferredFormat || 'pem';
  const extension = format === 'der' ? '.der' : '.pem';
  const defaultFilename = isChain ? `${hostname}-chain${extension}` : `${hostname}${extension}`;

  const resolved = await resolveOutputPath({
    out: outOption,
    defaultDir: defaultOutputDir,
    defaultFilename,
    extension,
    createDir: true,
    allowedDirs,
  });

  if (resolved.dirCreated) {
    logger.debug(`Created output directory: ${resolved.directory}`);
  }

  if (inferredFormat) {
    logger.debug(`Auto-inferred format '${format}' from output extension`);
  }

  return { filePath: resolved.filePath, format };
};

// ─────────────────────────────────────────────────────────────────────────────
// Display Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Display certificate info to console.
 */
const displayCertInfo = (certInfo: CertInfo, isSilent = false): void => {
  if (isSilent) return;
  logger.raw(logger.heading('\n--- Server Certificate ---', { color: 'green' }));
  logger.raw(`${logger.label('Subject:')} ${certInfo.subject}`);
  logger.raw(`${logger.label('Issuer: ')} ${certInfo.issuer}`);
  logger.raw(`${logger.label('Valid:  ')} ${certInfo.validFrom} to ${certInfo.validTo}`);
};

/**
 * Save certificate(s) to file in specified format.
 * @param filePath - Output file path
 * @param rawBuffers - Array of raw DER buffers
 * @param format - Output format ('pem' or 'der')
 * @param isChain - Whether saving a chain
 * @param isSilent - Whether to suppress output
 */
const saveCertToFile = (
  filePath: string,
  rawBuffers: Buffer[],
  format: OutputFormat,
  isChain: boolean,
  isSilent = false
): void => {
  if (format === 'der') {
    // DER format: concatenate raw buffers (for chain) or single buffer
    const content = Buffer.concat(rawBuffers);
    writeBinaryFile(filePath, content);
  } else {
    // PEM format: convert each buffer to PEM and join
    const pems = rawBuffers.map((buf) => bufferToPem(buf));
    const content = pems.join('\n');
    writeTextFile(filePath, content);
  }

  if (isSilent) return;

  const formatLabel = format.toUpperCase();
  if (isChain) {
    logger.success(
      `Full chain saved to ${filePath} (${rawBuffers.length} certificates, ${formatLabel})`
    );
  } else {
    logger.success(`Certificate saved to ${filePath} (${formatLabel})`);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Main Command Runner
// ─────────────────────────────────────────────────────────────────────────────

export const runGet = async (
  urlInput: string | undefined,
  options: { port?: string; out?: string; chain?: boolean },
  deps?: GetCommandDeps
): Promise<void> => {
  // Check if silent mode is enabled globally
  const isSilent = logger.isSilent();

  try {
    let configService: ConfigService;
    if (deps?.configService) {
      configService = deps.configService;
    } else {
      const { getContainer } = await import('../services/container');
      configService = getContainer().configService;
    }
    const config = configService.getConfig();

    // Interactive mode if no URL provided
    const isInteractive = !urlInput;
    let hostname: string;
    let port: number;
    let downloadChain: boolean;

    if (isInteractive) {
      // Prompt for missing values
      const url = await promptForUrl();
      const parsed = parseTarget(url);
      hostname = parsed.hostname;
      port = parsed.port ?? parsePortStrict(await promptForPort());
      downloadChain = await promptForChain();
    } else {
      const parsed = parseTarget(urlInput);
      hostname = parsed.hostname;

      const hasOptionPort = options.port !== undefined;
      const optionPort = options.port ?? '443';
      if (parsed.port !== undefined && hasOptionPort) {
        const parsedPort = parsed.port;
        const optionPortNumber = parsePortStrict(optionPort);
        if (optionPortNumber !== parsedPort) {
          throw new Error(
            `Conflicting ports provided: target uses ${parsedPort}, but --port is ${optionPortNumber}. ` +
              'Remove either host:port or --port.'
          );
        }
      }
      if (parsed.port !== undefined) {
        port = parsed.port;
      } else {
        port = parsePortStrict(optionPort);
      }
      downloadChain = options.chain || false;
    }

    if (!isSilent) {
      logger.info(
        `Getting certificate from ${logger.style(hostname, { color: 'cyan' })}:${port}...`
      );
    }

    const certInfo = await getCertificateFromUrl(hostname, port, config);
    const leafPem = bufferToPem(certInfo.raw);

    displayCertInfo(certInfo, isSilent);

    // Determine output path and format (auto-inferred from extension)
    const { filePath, format } = await getOutputFilePath(
      sanitizeHostnameForFilename(hostname),
      downloadChain,
      options.out,
      config
    );

    if (downloadChain) {
      const chainPems = await reconstructChain(leafPem, config, certInfo.infoAccess, isSilent);
      // Convert PEMs to buffers for consistent saving
      // Optimization: Use raw DER for leaf cert to avoid PEM→DER round-trip
      const chainBuffers = chainPems.map((pem, i) => (i === 0 ? certInfo.raw : pemToDer(pem)));
      saveCertToFile(filePath, chainBuffers, format, true, isSilent);
    } else {
      // Use raw buffer directly (more efficient, no conversion)
      saveCertToFile(filePath, [certInfo.raw], format, false, isSilent);
    }
  } catch (error: unknown) {
    if (handleEscInterrupt(error, 'Certificate fetch cancelled.')) return;
    // Errors are NEVER silenced
    logger.error(`Error getting certificate: ${getErrorMessage(error)}`);
  }
};
