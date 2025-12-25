import { parseHostname, parseTarget } from './get';

// ─────────────────────────────────────────────────────────────────────────────
// parseHostname
// ─────────────────────────────────────────────────────────────────────────────

describe('parseHostname', () => {
  describe('bare hostnames', () => {
    it('returns bare hostname as-is', () => {
      expect(parseHostname('google.com')).toBe('google.com');
    });

    it('returns hostname with subdomain as-is', () => {
      expect(parseHostname('www.google.com')).toBe('www.google.com');
    });

    it('returns IP address as-is', () => {
      expect(parseHostname('192.168.1.1')).toBe('192.168.1.1');
    });

    it('returns localhost as-is', () => {
      expect(parseHostname('localhost')).toBe('localhost');
    });
  });

  describe('HTTPS URLs', () => {
    it('extracts hostname from simple https URL', () => {
      expect(parseHostname('https://google.com')).toBe('google.com');
    });

    it('extracts hostname from https URL with path', () => {
      expect(parseHostname('https://example.com/some/path')).toBe('example.com');
    });

    it('extracts hostname from https URL with port', () => {
      expect(parseHostname('https://example.com:8443')).toBe('example.com');
    });

    it('extracts hostname from https URL with query string', () => {
      expect(parseHostname('https://api.example.com?key=value')).toBe('api.example.com');
    });

    it('extracts hostname from https URL with subdomain', () => {
      expect(parseHostname('https://sub.domain.example.com')).toBe('sub.domain.example.com');
    });
  });

  describe('HTTP URLs', () => {
    it('extracts hostname from http URL', () => {
      expect(parseHostname('http://insecure.com')).toBe('insecure.com');
    });

    it('extracts hostname from http URL with port', () => {
      expect(parseHostname('http://localhost:3000')).toBe('localhost');
    });
  });

  describe('edge cases', () => {
    it('handles URL with authentication (user:pass@host)', () => {
      expect(parseHostname('https://user:pass@secure.example.com')).toBe('secure.example.com');
    });

    it('handles IPv4 in URL', () => {
      expect(parseHostname('https://192.168.1.100:443')).toBe('192.168.1.100');
    });

    it('handles IPv6 in URL', () => {
      expect(parseHostname('https://[::1]:443')).toBe('[::1]');
    });

    it('handles trailing slash', () => {
      expect(parseHostname('https://example.com/')).toBe('example.com');
    });

    it('trims whitespace', () => {
      expect(parseHostname('  https://example.com  ')).toBe('example.com');
    });
  });

  describe('validation', () => {
    it('rejects unsupported URL schemes', () => {
      expect(() => parseHostname('ftp://example.com')).toThrow('Unsupported URL protocol');
    });

    it('rejects empty input', () => {
      expect(() => parseHostname('   ')).toThrow('Hostname is required');
    });

    it('rejects URL-ish chars in bare input', () => {
      expect(() => parseHostname('example.com/path')).toThrow('Invalid hostname');
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// parseTarget
// ─────────────────────────────────────────────────────────────────────────────

describe('parseTarget', () => {
  it('extracts port from URL when present', () => {
    expect(parseTarget('https://example.com:8443')).toEqual({
      hostname: 'example.com',
      port: 8443,
    });
  });

  it('extracts port from host:port', () => {
    expect(parseTarget('example.com:8443')).toEqual({ hostname: 'example.com', port: 8443 });
  });

  it('extracts port from [ipv6]:port', () => {
    expect(parseTarget('[::1]:8443')).toEqual({ hostname: '[::1]', port: 8443 });
  });
});
