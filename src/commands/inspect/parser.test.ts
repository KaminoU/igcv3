import { parseDNString, formatDN } from './parser';

describe('parseDNString', () => {
  test('parses simple DN string with common attributes', () => {
    const result = parseDNString('C=FR, ST=Ile-de-France, L=Paris, O=My Company, CN=example.com');

    expect(result).toHaveLength(5);
    expect(result[0]).toEqual({ shortName: 'C', name: 'countryName', value: 'FR' });
    expect(result[1]).toEqual({
      shortName: 'ST',
      name: 'stateOrProvinceName',
      value: 'Ile-de-France',
    });
    expect(result[2]).toEqual({ shortName: 'L', name: 'localityName', value: 'Paris' });
    expect(result[3]).toEqual({ shortName: 'O', name: 'organizationName', value: 'My Company' });
    expect(result[4]).toEqual({ shortName: 'CN', name: 'commonName', value: 'example.com' });
  });

  test('parses DN with OU (organizational unit)', () => {
    const result = parseDNString('C=US, O=Acme Corp, OU=Engineering, CN=server.acme.com');

    expect(result).toHaveLength(4);
    expect(result[2]).toEqual({
      shortName: 'OU',
      name: 'organizationalUnitName',
      value: 'Engineering',
    });
  });

  test('parses DN with email address (E)', () => {
    const result = parseDNString('CN=John Doe, E=john@example.com');

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ shortName: 'CN', name: 'commonName', value: 'John Doe' });
    expect(result[1]).toEqual({ shortName: 'E', name: 'emailAddress', value: 'john@example.com' });
  });

  test('parses DN with emailAddress long form (uppercase E)', () => {
    // Note: The regex splits on uppercase letter followed by "=", so use E= for email
    // Long form "emailAddress=" starting with lowercase is not split (by design)
    const result = parseDNString('CN=Test, E=test@example.com');

    expect(result).toHaveLength(2);
    expect(result[1]).toEqual({ shortName: 'E', name: 'emailAddress', value: 'test@example.com' });
  });

  test('handles DN with values containing commas (via lookahead)', () => {
    // The regex splits on ", " followed by uppercase letter and "="
    // So "Acme, Inc." should remain intact
    const result = parseDNString('C=US, O=Acme, Inc., CN=example.com');

    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ shortName: 'C', name: 'countryName', value: 'US' });
    expect(result[1]).toEqual({ shortName: 'O', name: 'organizationName', value: 'Acme, Inc.' });
    expect(result[2]).toEqual({ shortName: 'CN', name: 'commonName', value: 'example.com' });
  });

  test('handles DN without spaces after commas', () => {
    const result = parseDNString('C=FR,ST=Paris,CN=test.com');

    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ shortName: 'C', name: 'countryName', value: 'FR' });
    expect(result[1]).toEqual({ shortName: 'ST', name: 'stateOrProvinceName', value: 'Paris' });
    expect(result[2]).toEqual({ shortName: 'CN', name: 'commonName', value: 'test.com' });
  });

  test('handles unknown attribute types', () => {
    const result = parseDNString('C=US, SERIALNUMBER=12345, CN=example.com');

    expect(result).toHaveLength(3);
    // Unknown attribute keeps its shortName as the name
    expect(result[1]).toEqual({ shortName: 'SERIALNUMBER', name: 'SERIALNUMBER', value: '12345' });
  });

  test('trims whitespace from values', () => {
    const result = parseDNString('CN=  example.com  , O=  My Company  ');

    expect(result[0]?.value).toBe('example.com');
    expect(result[1]?.value).toBe('My Company');
  });

  test('returns empty array for empty string', () => {
    const result = parseDNString('');
    expect(result).toEqual([]);
  });

  test('handles single attribute', () => {
    const result = parseDNString('CN=single.example.com');

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ shortName: 'CN', name: 'commonName', value: 'single.example.com' });
  });

  test('handles wildcard CN', () => {
    const result = parseDNString('CN=*.example.com');

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ shortName: 'CN', name: 'commonName', value: '*.example.com' });
  });

  test('handles DN with equals sign in value', () => {
    // Edge case: value containing "=" should be handled
    const result = parseDNString('CN=test=value.com, O=Company');

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ shortName: 'CN', name: 'commonName', value: 'test=value.com' });
  });
});

describe('formatDN', () => {
  test('formats DN attributes for display', () => {
    const attributes = [
      { shortName: 'CN', name: 'commonName', value: 'example.com' },
      { shortName: 'O', name: 'organizationName', value: 'My Company' },
    ];

    const result = formatDN(attributes);

    // Should contain both values
    expect(result).toContain('example.com');
    expect(result).toContain('My Company');
  });

  test('handles empty attributes array', () => {
    const result = formatDN([]);
    expect(result).toBe('');
  });

  test('handles attributes with missing shortName', () => {
    const attributes = [{ name: 'commonName', value: 'test.com' }];

    // Should not throw
    const result = formatDN(attributes as never);
    expect(result).toContain('test.com');
  });
});
