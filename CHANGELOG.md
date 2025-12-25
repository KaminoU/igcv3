# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0][1.1.0] - 2025-12-25

### Changed

- Replace deprecated `inquirer-interrupted-prompt` with pure Node.js implementation
- Extract `LOG_LEVEL_MAP` constant to eliminate code duplication
- Fix Ctrl+C exit code (130 instead of 0) for proper signal handling

### Added

- `isNodeError` and `isNodeErrorCode` type guards in `errors.ts`
- Documentation for config cascade order in `schema.ts`
- Comments explaining silent catch blocks in `bundle-helpers.ts`

### Fixed

- ESC key handling now works without external dependencies
- Jest compatibility via test environment detection

## [1.0.0][1.0.0] - 2025-12-25

### Added

#### Commands

- `generate` / `gen` - Key pair and CSR generation with interactive prompts
- `inspect` / `read` - Certificate and CSR analysis with multiple output options
- `get` - Remote certificate retrieval via TLS connection
- `bundle` - Certificate chain assembly with auto-sorting
- `scaffold` - Configuration template generation

#### Cryptography (`@peculiar/x509`)

- RSA support (2048, 4096 bits)
- ECDSA support (P-256, P-384, P-521)
- Ed25519 support for modern cryptography
- SHA-256, SHA-384, SHA-512 signature algorithms
- PEM and DER encoding formats
- Full ECDSA and Ed25519 support in batch manifest mode
- Signature algorithm display in `inspect` command (RSA, ECDSA-SHA*, Ed25519)

#### Configuration

- YAML configuration files with cascading (custom → local → user → system)
- Reusable presets (`web-standard`, `web-modern`, `vpn-user`, `internal-service`, `machine`)
- Manifest mode for batch certificate generation with all key algorithms
- Template variables (`--vars KEY=value`)
- Chain validation configuration (`chain.conf.yml`)

#### UX

- Hybrid CLI: interactive prompts when arguments are missing
- Fuzzy file picker for certificate selection
- Colored output with status icons
- `--silent` mode for scripting
- PEM/DER format conversion (auto-inferred)
- JSON output for scripting (`--json`)
- Key-pair matching verification (`--key`)
- DN parsing helper for improved Distinguished Name formatting

#### Documentation

- Batch manifest demonstration GIF in README
- Comprehensive example manifests for RSA, ECDSA, and Ed25519
- Simplified Custom Preset Example for better readability

#### Quality

- Unit tests (Jest) and integration/E2E tests (PowerShell)
- Unit tests for DN parsing and manifest algorithm support
- GitHub Actions CI/CD (Node 20.x, 22.x)
- TypeDoc API documentation
- Type safety improvements (P1/P2 audit findings addressed)

### Changed

- Enhanced inspect command to show signature algorithms for all key types
- Improved type narrowing for discriminated unions in manifest processing
- Simplified README Custom Preset Example (removed verbose key/CSR settings)

### Fixed

- Type safety improvements for RSA key assertions (audit P2)
- Removed redundant type cast in manifest processing (audit P2)
- Added defensive comments for Forge-only RSA CSR parsing paths

[1.1.0]: https://github.com/KaminoU/igcv3/releases/tag/v1.1.0
[1.0.0]: https://github.com/KaminoU/igcv3/releases/tag/v1.0.0
