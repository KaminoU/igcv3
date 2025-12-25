/**
 * Shared helpers for CSR extension extraction.
 * @module inspect/csr-extensions
 */

import forge from 'node-forge';
import { ForgeExtension } from './types';

/**
 * Safely get CSR extension request attribute.
 * node-forge CSR type doesn't expose getAttribute, but it exists at runtime.
 */
export const getCsrExtensionRequest = (
  csr: forge.pki.CertificateSigningRequest
): { extensions?: ForgeExtension[] } | undefined => {
  const csrAny = csr as unknown as {
    getAttribute?: (opts: { name: string }) => { extensions?: ForgeExtension[] } | undefined;
  };
  if (typeof csrAny.getAttribute !== 'function') return undefined;
  return csrAny.getAttribute({ name: 'extensionRequest' });
};

/**
 * Get CSR extensions, defaulting to empty array when missing.
 */
export const getCsrExtensions = (csr: forge.pki.CertificateSigningRequest): ForgeExtension[] => {
  return getCsrExtensionRequest(csr)?.extensions ?? [];
};
