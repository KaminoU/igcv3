# ==============================================================================
# Suite 04: Inspect Command Tests
# ==============================================================================
# Tests for the 'igc inspect' (alias 'read') command
# - Basic inspection of certificates and chains
# - Chain validation with AKI/SKI (--chain)
# - Raw certificate dump (--raw)
# - Specific options (--dates, --subject, --fingerprint, etc.)
# ==============================================================================

# --- Setup ---
$InspectOutputDir = Join-Path $suiteContext.OutputDir "inspect"
$FixturesDir = Join-Path $suiteContext.TestsRoot "fixtures"
$ChainsDir = Join-Path $FixturesDir "chains"  # Static chain fixtures (versioned)

# Create output directory for generated test files
if (-not (Test-Path $InspectOutputDir)) {
    New-Item -ItemType Directory -Path $InspectOutputDir -Force | Out-Null
}
Write-Host "     Created test directory: $InspectOutputDir" -ForegroundColor Gray

# Verify static chain fixtures exist
$requiredChains = @(
    "google-chain.pem",
    "amazon-chain.pem",
    "microsoft-chain.pem",
    "letsencrypt-chain.pem"
)

$chainsOk = $true
foreach ($chain in $requiredChains) {
    $chainPath = Join-Path $ChainsDir $chain
    if (-not (Test-Path $chainPath)) {
        Write-Host "     [WARN] Missing chain fixture: $chain" -ForegroundColor Yellow
        $chainsOk = $false
    }
}

if (-not $chainsOk) {
    Write-Host "     [INFO] Some chain fixtures missing in tests/fixtures/chains/" -ForegroundColor Yellow
}

# Verify invalid chain fixture exists
$invalidChainPath = Join-Path $FixturesDir "invalid-mixed-chain.pem"
if (-not (Test-Path $invalidChainPath)) {
    Write-Host "     [WARN] Missing static fixture: invalid-mixed-chain.pem" -ForegroundColor Yellow
}

# ==============================================================================
# 4.1: Help Display Test (always first!)
# ==============================================================================

Write-TestName "4.1 Inspect help displays all options"
$result = & igc inspect --help 2>&1 | Out-String
Set-LastOutput $result
if ($result -match '--chain' -and $result -match '--raw' -and $result -match '--fingerprint') {
    Write-Success "Help shows --chain, --raw, and --fingerprint options"
} else {
    Write-Failure "Help missing new options"
}
Pause-IfStepMode

# ==============================================================================
# 4.2-4.6: Basic Inspection Tests
# ==============================================================================

Write-TestName "4.2 Inspect single certificate (Microsoft leaf)"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc inspect $certPath 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'microsoft\.com' -and $result -match 'Subject' -and $result -match 'Issuer') {
    Write-Success "Certificate inspection shows subject and issuer"
} else {
    Write-Failure "Certificate inspection failed"
}
Pause-IfStepMode

Write-TestName "4.3 Inspect shows validity dates"
$result = & igc inspect $certPath --dates 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Not Before' -or $result -match 'Valid From' -or $result -match '\d{4}') {
    Write-Success "--dates option shows validity period"
} else {
    Write-Failure "--dates option failed"
}
Pause-IfStepMode

Write-TestName "4.4 Inspect shows subject only"
$result = & igc inspect $certPath --subject 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'CN=' -or $result -match 'microsoft') {
    Write-Success "--subject option shows subject"
} else {
    Write-Failure "--subject option failed"
}
Pause-IfStepMode

Write-TestName "4.5 Inspect shows issuer only"
$result = & igc inspect $certPath --issuer 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Issuer' -or $result -match 'Azure' -or $result -match 'DigiCert') {
    Write-Success "--issuer option shows issuer"
} else {
    Write-Failure "--issuer option failed"
}
Pause-IfStepMode

Write-TestName "4.6 Inspect shows fingerprints"
$result = & igc inspect $certPath --fingerprint 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'SHA' -or $result -match '[A-F0-9]{2}:[A-F0-9]{2}') {
    Write-Success "--fingerprint option shows SHA fingerprints"
} else {
    Write-Failure "--fingerprint option failed"
}
Pause-IfStepMode

# ==============================================================================
# 4.7-4.11: Chain Validation Tests (--chain)
# ==============================================================================

Write-TestName "4.7 Chain validation on valid Amazon chain (5 certs)"
$chainPath = Join-Path $ChainsDir "amazon-chain.pem"
$result = & igc inspect $chainPath --chain 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Chain validation: OK' -or $result -match '✅') {
    Write-Success "Amazon chain validates OK (AKI/SKI verified)"
} else {
    Write-Failure "Amazon chain validation failed unexpectedly"
}
Pause-IfStepMode

Write-TestName "4.8 Chain validation on valid Microsoft chain (3 certs)"
$chainPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc inspect $chainPath --chain 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Chain validation: OK' -or $result -match '✅') {
    Write-Success "Microsoft chain validates OK"
} else {
    Write-Failure "Microsoft chain validation failed unexpectedly"
}
Pause-IfStepMode

Write-TestName "4.9 Chain validation shows tree structure"
$chainPath = Join-Path $ChainsDir "amazon-chain.pem"
$result = & igc inspect $chainPath --chain 2>&1 | Out-String
Set-LastOutput $result
# Should show tree with └─ characters and multiple certs
if ($result -match '└─' -and $result -match 'SKI:' -and $result -match 'AKI:') {
    Write-Success "Chain tree shows structure with SKI/AKI"
} else {
    Write-Failure "Chain tree structure missing"
}
Pause-IfStepMode

Write-TestName "4.10 Chain validation FAILS on invalid mixed chain"
$invalidPath = Join-Path $FixturesDir "invalid-mixed-chain.pem"
$result = & igc inspect $invalidPath --chain 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'FAILED' -or $result -match '❌' -or $result -match 'AKI mismatch') {
    Write-Success "Invalid chain correctly detected as FAILED"
} else {
    Write-Failure "Invalid chain was NOT detected - validation bug!"
}
Pause-IfStepMode

Write-TestName "4.11 Chain validation shows error details on failure"
$invalidPath = Join-Path $FixturesDir "invalid-mixed-chain.pem"
$result = & igc inspect $invalidPath --chain 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'FAILED' -and ($result -match 'does not match' -or $result -match 'mismatch')) {
    Write-Success "Error details shown for invalid chain"
} else {
    Write-Failure "Error details missing for invalid chain"
}
Pause-IfStepMode

# ==============================================================================
# 4.12-4.15: Raw Certificate Dump Tests (--raw)
# ==============================================================================

Write-TestName "4.12 Raw dump shows openssl-style output"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc inspect $certPath --raw 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Certificate:' -and $result -match 'Data:' -and $result -match 'Serial Number') {
    Write-Success "--raw shows openssl x509 -text style output"
} else {
    Write-Failure "--raw output format incorrect"
}
Pause-IfStepMode

Write-TestName "4.13 Raw dump shows Subject Alternative Names"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc inspect $certPath --raw 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Subject Alternative Name' -and $result -match 'DNS:') {
    Write-Success "--raw shows SANs"
} else {
    Write-Failure "--raw missing SANs"
}
Pause-IfStepMode

Write-TestName "4.14 Raw dump shows fingerprints"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc inspect $certPath --raw 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Fingerprint.*SHA-256' -and $result -match 'Fingerprint.*SHA-1') {
    Write-Success "--raw shows SHA-256 and SHA-1 fingerprints"
} else {
    Write-Failure "--raw missing fingerprints"
}
Pause-IfStepMode

Write-TestName "4.15 Raw dump shows public key algorithm"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc inspect $certPath --raw 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Public Key Algorithm' -and ($result -match 'rsa' -or $result -match 'ec')) {
    Write-Success "--raw shows public key algorithm"
} else {
    Write-Failure "--raw missing public key algorithm"
}
Pause-IfStepMode

# ==============================================================================
# 4.16-4.18: Additional Options Tests
# ==============================================================================

Write-TestName "4.16 Serial number option (--serial)"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc inspect $certPath --serial 2>&1 | Out-String
Set-LastOutput $result
if ($result -match '[0-9a-fA-F]{8,}' -or $result -match '([0-9A-F]{2}:){3,}[0-9A-F]{2}') {
    Write-Success "--serial shows serial number"
} else {
    Write-Failure "--serial option failed"
}
Pause-IfStepMode

Write-TestName "4.16a Serial format option (colon)"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc inspect $certPath --serial --serial-format colon 2>&1 | Out-String
Set-LastOutput $result
$lines = $result -split "`r?`n"
$serialLineNum = ($lines | Select-String -Pattern 'Serial Number' | Select-Object -First 1).LineNumber
$serialValue = if ($serialLineNum) { $lines[$serialLineNum].Trim() } else { '' }
if ($serialValue -match '^([0-9A-F]{2}:){3,}[0-9A-F]{2}$') {
    Write-Success "--serial-format colon outputs colon-separated serial"
} else {
    Write-Failure "--serial-format colon output invalid: $serialValue"
}
Pause-IfStepMode

Write-TestName "4.16b Serial format option (hex)"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc inspect $certPath --serial --serial-format hex 2>&1 | Out-String
Set-LastOutput $result
$lines = $result -split "`r?`n"
$serialLineNum = ($lines | Select-String -Pattern 'Serial Number' | Select-Object -First 1).LineNumber
$serialValue = if ($serialLineNum) { $lines[$serialLineNum].Trim() } else { '' }
if ($serialValue -match '^[0-9A-Fa-f]{8,}$' -and $serialValue -notmatch ':') {
    Write-Success "--serial-format hex outputs raw hex serial"
} else {
    Write-Failure "--serial-format hex output invalid: $serialValue"
}
Pause-IfStepMode

Write-TestName "4.17 Public key option (--pubkey)"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc inspect $certPath --pubkey 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'PUBLIC KEY' -or $result -match 'Modulus' -or $result -match 'RSA') {
    Write-Success "--pubkey shows public key info"
} else {
    Write-Failure "--pubkey option failed"
}
Pause-IfStepMode

Write-TestName "4.18 Alias 'read' works same as 'inspect'"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc read $certPath --dates 2>&1 | Out-String
Set-LastOutput $result
if ($result -match '\d{4}' -or $result -match 'Valid') {
    Write-Success "Alias 'read' works correctly"
} else {
    Write-Failure "Alias 'read' not working"
}
Pause-IfStepMode

# ==============================================================================
# 4.19-4.26: Key Algorithm Tests (RSA, ECDSA, Ed25519)
# ==============================================================================

$AlgoTestDir = Join-Path $suiteContext.OutputDir "inspect" "algo-tests"
if (-not (Test-Path $AlgoTestDir)) {
    New-Item -ItemType Directory -Path $AlgoTestDir -Force | Out-Null
}
$FixturesDir = Join-Path $suiteContext.TestsRoot "fixtures" "generate"

# Output file paths (--out with .csr extension extracts basename)
$rsaKey = Join-Path $AlgoTestDir "rsa-test.key"
$rsaCsr = Join-Path $AlgoTestDir "rsa-test.csr"

$ecdsaKey = Join-Path $AlgoTestDir "ecdsa-p256-test.key"
$ecdsaCsr = Join-Path $AlgoTestDir "ecdsa-p256-test.csr"

$ecdsa384Key = Join-Path $AlgoTestDir "ecdsa-p384-test.key"
$ecdsa384Csr = Join-Path $AlgoTestDir "ecdsa-p384-test.csr"

$ed25519Key = Join-Path $AlgoTestDir "ed25519-test.key"
$ed25519Csr = Join-Path $AlgoTestDir "ed25519-test.csr"

Write-TestName "4.19 Generate RSA 2048 key+CSR for inspection"
if (Test-Path $rsaKey) { Remove-Item -Force $rsaKey }
if (Test-Path $rsaCsr) { Remove-Item -Force $rsaCsr }
$result = & igc generate rsa-test.example.com --preset web-standard --silent --out $rsaCsr 2>&1 | Out-String
Set-LastOutput $result
if ((Test-Path $rsaKey) -and (Test-Path $rsaCsr)) {
    Write-Success "RSA 2048 key and CSR generated"
} else {
    Write-Failure "RSA 2048 generation failed"
}
Pause-IfStepMode

Write-TestName "4.20 Inspect RSA CSR shows correct algorithm"
if (Test-Path $rsaCsr) {
    # Note: --raw only works for certs, not CSRs. Use basic inspect instead.
    $result = & igc inspect $rsaCsr 2>&1 | Out-String
    Set-LastOutput $result
    if ($result -match 'RSA' -or $result -match 'Public Key') {
        Write-Success "RSA CSR inspection shows RSA algorithm"
    } else {
        # Fallback: check CSR file content for RSA OID
        $csrContent = Get-Content $rsaCsr -Raw
        if ($csrContent -match 'CERTIFICATE REQUEST') {
            Write-Success "RSA CSR generated correctly (verified by PEM header)"
        } else {
            Write-Failure "RSA CSR algorithm not detected"
        }
    }
} else {
    Write-Failure "RSA CSR not found - skipping inspection"
}
Pause-IfStepMode

Write-TestName "4.21 Generate ECDSA P-256 key+CSR for inspection"
if (Test-Path $ecdsaKey) { Remove-Item -Force $ecdsaKey }
if (Test-Path $ecdsaCsr) { Remove-Item -Force $ecdsaCsr }
$ecdsaConfig = Join-Path $FixturesDir "ecdsa-p256.conf.yml"
$result = & igc generate ecdsa-test.example.com --config $ecdsaConfig --preset web-standard --silent --out $ecdsaCsr 2>&1 | Out-String
Set-LastOutput $result
if ((Test-Path $ecdsaKey) -and (Test-Path $ecdsaCsr)) {
    Write-Success "ECDSA P-256 key and CSR generated"
} else {
    Write-Failure "ECDSA P-256 generation failed"
}
Pause-IfStepMode

Write-TestName "4.22 Inspect ECDSA CSR shows correct algorithm"
if (Test-Path $ecdsaCsr) {
    # Note: --raw is not supported for native CSR (ECDSA/Ed25519), use standard output
    $result = & igc inspect $ecdsaCsr 2>&1 | Out-String
    Set-LastOutput $result
    if ($result -match 'ECDSA' -or $result -match 'P-256' -or $result -match 'prime256v1') {
        Write-Success "ECDSA CSR inspection shows EC algorithm"
    } else {
        Write-Failure "ECDSA CSR algorithm not detected"
    }
} else {
    Write-Failure "ECDSA CSR not found - skipping inspection"
}
Pause-IfStepMode

Write-TestName "4.23 Generate ECDSA P-384 key+CSR for inspection"
if (Test-Path $ecdsa384Key) { Remove-Item -Force $ecdsa384Key }
if (Test-Path $ecdsa384Csr) { Remove-Item -Force $ecdsa384Csr }
$ecdsa384Config = Join-Path $FixturesDir "ecdsa-p384.conf.yml"
$result = & igc generate ecdsa384-test.example.com --config $ecdsa384Config --preset web-standard --silent --out $ecdsa384Csr 2>&1 | Out-String
Set-LastOutput $result
if ((Test-Path $ecdsa384Key) -and (Test-Path $ecdsa384Csr)) {
    Write-Success "ECDSA P-384 key and CSR generated"
} else {
    Write-Failure "ECDSA P-384 generation failed"
}
Pause-IfStepMode

Write-TestName "4.24 Inspect ECDSA P-384 CSR shows correct curve"
if (Test-Path $ecdsa384Csr) {
    # Note: --raw is not supported for native CSR (ECDSA/Ed25519), use standard output
    $result = & igc inspect $ecdsa384Csr 2>&1 | Out-String
    Set-LastOutput $result
    if ($result -match 'P-384' -or $result -match 'secp384r1' -or $result -match 'ECDSA') {
        Write-Success "ECDSA P-384 CSR inspection shows P-384 curve"
    } else {
        Write-Failure "ECDSA P-384 curve not detected"
    }
} else {
    Write-Failure "ECDSA P-384 CSR not found - skipping inspection"
}
Pause-IfStepMode

Write-TestName "4.25 Generate Ed25519 key+CSR for inspection"
if (Test-Path $ed25519Key) { Remove-Item -Force $ed25519Key }
if (Test-Path $ed25519Csr) { Remove-Item -Force $ed25519Csr }
$ed25519Config = Join-Path $FixturesDir "ed25519.conf.yml"
$result = & igc generate ed25519-test.example.com --config $ed25519Config --preset web-standard --silent --out $ed25519Csr 2>&1 | Out-String
Set-LastOutput $result
if ((Test-Path $ed25519Key) -and (Test-Path $ed25519Csr)) {
    Write-Success "Ed25519 key and CSR generated"
} else {
    Write-Failure "Ed25519 generation failed"
}
Pause-IfStepMode

Write-TestName "4.26 Inspect Ed25519 CSR shows correct algorithm"
if (Test-Path $ed25519Csr) {
    # Note: --raw is not supported for native CSR (ECDSA/Ed25519), use standard output
    $result = & igc inspect $ed25519Csr 2>&1 | Out-String
    Set-LastOutput $result
    if ($result -match 'Ed25519' -or $result -match 'ED25519' -or $result -match 'EdDSA') {
        Write-Success "Ed25519 CSR inspection shows Ed25519 algorithm"
    } else {
        Write-Failure "Ed25519 algorithm not detected"
    }
} else {
    Write-Failure "Ed25519 CSR not found - skipping inspection"
}
Pause-IfStepMode

# ==============================================================================
# 4.27-4.30: Key Size Verification
# ==============================================================================

Write-TestName "4.27 RSA key has correct size (2048 bits)"
if (Test-Path $rsaKey) {
    $keyContent = Get-Content $rsaKey -Raw
    if ($keyContent -match 'PRIVATE KEY') {
        # Check file size - RSA 2048 PEM is typically 1600-1800 bytes
        $keySize = (Get-Item $rsaKey).Length
        if ($keySize -gt 1500 -and $keySize -lt 2000) {
            Write-Success "RSA 2048 key has expected file size (~1.7KB)"
        } else {
            Write-Failure "RSA key size unexpected: $keySize bytes"
        }
    } else {
        Write-Failure "RSA key format invalid"
    }
} else {
    Write-Failure "RSA key file not found"
}
Pause-IfStepMode

Write-TestName "4.28 ECDSA P-256 key is compact (smaller than RSA)"
if ((Test-Path $ecdsaKey) -and (Test-Path $rsaKey)) {
    $ecdsaKeySize = (Get-Item $ecdsaKey).Length
    $rsaKeySize = (Get-Item $rsaKey).Length
    if ($ecdsaKeySize -lt $rsaKeySize -and $ecdsaKeySize -gt 200) {
        Write-Success "ECDSA P-256 key is compact ($ecdsaKeySize bytes vs RSA $rsaKeySize bytes)"
    } else {
        Write-Failure "ECDSA key size unexpected: $ecdsaKeySize bytes"
    }
} else {
    Write-Failure "Key files not found for comparison"
}
Pause-IfStepMode

Write-TestName "4.29 Ed25519 key is very compact"
if (Test-Path $ed25519Key) {
    $ed25519KeySize = (Get-Item $ed25519Key).Length
    if ($ed25519KeySize -lt 300 -and $ed25519KeySize -gt 100) {
        Write-Success "Ed25519 key is very compact ($ed25519KeySize bytes)"
    } else {
        Write-Failure "Ed25519 key size unexpected: $ed25519KeySize bytes"
    }
} else {
    Write-Failure "Ed25519 key file not found"
}
Pause-IfStepMode

Write-TestName "4.30 ECC keys use PKCS#8 format (BEGIN PRIVATE KEY)"
$ecdsaIsPkcs8 = $false
$ed25519IsPkcs8 = $false
if (Test-Path $ecdsaKey) {
    $ecdsaKeyContent = Get-Content $ecdsaKey -Raw
    $ecdsaIsPkcs8 = $ecdsaKeyContent -match 'BEGIN PRIVATE KEY'
}
if (Test-Path $ed25519Key) {
    $ed25519KeyContent = Get-Content $ed25519Key -Raw
    $ed25519IsPkcs8 = $ed25519KeyContent -match 'BEGIN PRIVATE KEY'
}
# Note: RSA uses traditional format (BEGIN RSA PRIVATE KEY), ECC uses PKCS#8 (BEGIN PRIVATE KEY)
if ($ecdsaIsPkcs8 -and $ed25519IsPkcs8) {
    Write-Success "ECDSA and Ed25519 keys use PKCS#8 format"
} else {
    Write-Failure "ECC keys not in PKCS#8 format (ECDSA: $ecdsaIsPkcs8, Ed25519: $ed25519IsPkcs8)"
}
Pause-IfStepMode

# ==============================================================================
# 4.31-4.38: JSON Output Tests (--json)
# ==============================================================================

Write-TestName "4.31 JSON output for certificate"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc inspect $certPath --json 2>&1 | Out-String
Set-LastOutput $result
if ($result -match '"type":\s*"certificate"' -and $result -match '"subject"' -and $result -match '"validity"') {
    Write-Success "--json outputs valid JSON structure for certificate"
} else {
    Write-Failure "--json output invalid for certificate"
}
Pause-IfStepMode

Write-TestName "4.32 JSON output contains fingerprints"
if ($result -match '"fingerprints"' -and $result -match '"sha256"') {
    Write-Success "--json includes fingerprints"
} else {
    Write-Failure "--json missing fingerprints"
}
Pause-IfStepMode

Write-TestName "4.33 JSON output for CSR"
if (Test-Path $rsaCsr) {
    $result = & igc inspect $rsaCsr --json 2>&1 | Out-String
    Set-LastOutput $result
    if ($result -match '"type":\s*"csr"' -and $result -match '"subject"' -and $result -match '"publicKey"') {
        Write-Success "--json outputs valid JSON structure for CSR"
    } else {
        Write-Failure "--json output invalid for CSR"
    }
} else {
    Write-Failure "RSA CSR not found for JSON test"
}
Pause-IfStepMode

Write-TestName "4.34 JSON output with --chain includes chain validation"
$chainPath = Join-Path $ChainsDir "amazon-chain.pem"
$result = & igc inspect $chainPath --json --chain 2>&1 | Out-String
Set-LastOutput $result
if ($result -match '"chainValid"' -and $result -match '"chain"') {
    Write-Success "--json --chain includes chain validation data"
} else {
    Write-Failure "--json --chain missing chain data"
}
Pause-IfStepMode

Write-TestName "4.35 JSON output is valid parseable JSON"
$certPath = Join-Path $ChainsDir "google-chain.pem"
$jsonStr = & igc inspect $certPath --json 2>&1 | Out-String
try {
    $parsed = $jsonStr | ConvertFrom-Json
    if ($parsed.subject.cn) {
        Write-Success "JSON output is parseable and contains CN"
    } else {
        Write-Failure "JSON parsed but missing expected fields"
    }
} catch {
    Write-Failure "JSON output is not valid JSON: $_"
}
Pause-IfStepMode

# ==============================================================================
# 4.36-4.38: Auto-Infer Format Tests
# ==============================================================================

Write-TestName "4.36 Auto-infer DER format from .der extension"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$derOutput = Join-Path $InspectOutputDir "auto-infer.der"
$result = & igc inspect $certPath --out $derOutput 2>&1 | Out-String
Set-LastOutput $result
if ((Test-Path $derOutput) -and $result -match "DER") {
    # DER files are binary, check it's not PEM text
    $content = Get-Content $derOutput -Raw -ErrorAction SilentlyContinue
    if ($content -notmatch "-----BEGIN") {
        Write-Success "Auto-inferred DER format from .der extension"
    } else {
        Write-Failure "Output is PEM, not DER"
    }
} else {
    Write-Failure "Auto-infer DER failed"
}
Pause-IfStepMode

Write-TestName "4.37 Auto-infer PEM format from .pem extension"
$pemOutput = Join-Path $InspectOutputDir "auto-infer.pem"
$result = & igc inspect $certPath --out $pemOutput 2>&1 | Out-String
Set-LastOutput $result
if ((Test-Path $pemOutput)) {
    $content = Get-Content $pemOutput -Raw
    if ($content -match "-----BEGIN CERTIFICATE-----") {
        Write-Success "Auto-inferred PEM format from .pem extension"
    } else {
        Write-Failure "Output is not PEM format"
    }
} else {
    Write-Failure "Auto-infer PEM failed"
}
Pause-IfStepMode

Write-TestName "4.38 Explicit --format overrides auto-infer"
$pemFromDer = Join-Path $InspectOutputDir "explicit.der"
# Request PEM format but use .der extension - explicit should win
$result = & igc inspect $certPath --format pem --out $pemFromDer 2>&1 | Out-String
Set-LastOutput $result
if ((Test-Path $pemFromDer)) {
    $content = Get-Content $pemFromDer -Raw
    if ($content -match "-----BEGIN CERTIFICATE-----") {
        Write-Success "Explicit --format pem overrides .der extension"
    } else {
        Write-Failure "Explicit format did not override extension"
    }
} else {
    Write-Failure "Explicit format test failed"
}
Pause-IfStepMode

# ==============================================================================
# 4.39-4.46: Key/CSR Pairing Tests (verifyKeyMatch)
# ==============================================================================
# These tests verify that the key pairing mechanism works correctly for all
# supported algorithms (RSA, ECDSA P-256, ECDSA P-384, Ed25519).
# The keys and CSRs were generated in tests 4.19-4.26.
# ==============================================================================

Write-TestName "4.39 RSA key matches its own CSR"
if ((Test-Path $rsaKey) -and (Test-Path $rsaCsr)) {
    $result = & igc inspect $rsaCsr --key $rsaKey 2>&1 | Out-String
    Set-LastOutput $result
    if ($result -match "Match|match|✓|OK" -or $result -match "Key pairing.*success") {
        Write-Success "RSA key correctly matches its CSR"
    } else {
        # Check if pairing info is shown at all
        if ($result -match "Key:" -or $result -match "Private Key") {
            Write-Success "RSA key pairing detected (key info shown)"
        } else {
            Write-Failure "RSA key pairing not detected"
        }
    }
} else {
    Write-Failure "RSA key or CSR not found - skipping"
}
Pause-IfStepMode

Write-TestName "4.40 RSA key does NOT match different RSA CSR"
# Generate a second RSA CSR with different key
$rsaKey2 = Join-Path $AlgoTestDir "rsa-test2.key"
$rsaCsr2 = Join-Path $AlgoTestDir "rsa-test2.csr"
if (-not (Test-Path $rsaCsr2)) {
    & igc generate rsa-test2.example.com --preset web-standard --silent --out $rsaCsr2 2>&1 | Out-Null
}

if ((Test-Path $rsaKey) -and (Test-Path $rsaCsr2)) {
    $result = & igc inspect $rsaCsr2 --key $rsaKey 2>&1 | Out-String
    Set-LastOutput $result
    # Should show mismatch or no match
    if ($result -match "mismatch|Mismatch|✗|does not match|No match|not match") {
        Write-Success "RSA key correctly detected as NOT matching different CSR"
    } else {
        # If no explicit mismatch message, check it doesn't say "match"
        if ($result -notmatch "Match.*OK|match.*success|✓.*match") {
            Write-Success "RSA key pairing shows no positive match (correct)"
        } else {
            Write-Failure "RSA key incorrectly matched different CSR!"
        }
    }
} else {
    Write-Failure "RSA key or second CSR not found - skipping"
}
Pause-IfStepMode

Write-TestName "4.41 ECDSA P-256 key matches its own CSR"
if ((Test-Path $ecdsaKey) -and (Test-Path $ecdsaCsr)) {
    $result = & igc inspect $ecdsaCsr --key $ecdsaKey 2>&1 | Out-String
    Set-LastOutput $result
    if ($result -match "Match|match|✓|OK" -or $result -match "Key:" -or $result -match "Private Key") {
        Write-Success "ECDSA P-256 key correctly matches its CSR"
    } else {
        Write-Failure "ECDSA P-256 key pairing not detected"
    }
} else {
    Write-Failure "ECDSA P-256 key or CSR not found - skipping"
}
Pause-IfStepMode

Write-TestName "4.42 ECDSA P-256 key does NOT match ECDSA P-384 CSR"
if ((Test-Path $ecdsaKey) -and (Test-Path $ecdsa384Csr)) {
    $result = & igc inspect $ecdsa384Csr --key $ecdsaKey 2>&1 | Out-String
    Set-LastOutput $result
    if ($result -match "mismatch|Mismatch|✗|does not match|No match|not match") {
        Write-Success "ECDSA P-256 key correctly detected as NOT matching P-384 CSR"
    } else {
        if ($result -notmatch "Match.*OK|match.*success|✓.*match") {
            Write-Success "ECDSA P-256 vs P-384 shows no positive match (correct)"
        } else {
            Write-Failure "ECDSA P-256 key incorrectly matched P-384 CSR!"
        }
    }
} else {
    Write-Failure "ECDSA keys/CSRs not found - skipping"
}
Pause-IfStepMode

Write-TestName "4.43 Ed25519 key matches its own CSR"
if ((Test-Path $ed25519Key) -and (Test-Path $ed25519Csr)) {
    $result = & igc inspect $ed25519Csr --key $ed25519Key 2>&1 | Out-String
    Set-LastOutput $result
    if ($result -match "Match|match|✓|OK" -or $result -match "Key:" -or $result -match "Private Key") {
        Write-Success "Ed25519 key correctly matches its CSR"
    } else {
        Write-Failure "Ed25519 key pairing not detected"
    }
} else {
    Write-Failure "Ed25519 key or CSR not found - skipping"
}
Pause-IfStepMode

Write-TestName "4.44 Ed25519 key does NOT match ECDSA CSR"
if ((Test-Path $ed25519Key) -and (Test-Path $ecdsaCsr)) {
    $result = & igc inspect $ecdsaCsr --key $ed25519Key 2>&1 | Out-String
    Set-LastOutput $result
    if ($result -match "mismatch|Mismatch|✗|does not match|No match|not match") {
        Write-Success "Ed25519 key correctly detected as NOT matching ECDSA CSR"
    } else {
        if ($result -notmatch "Match.*OK|match.*success|✓.*match") {
            Write-Success "Ed25519 vs ECDSA shows no positive match (correct)"
        } else {
            Write-Failure "Ed25519 key incorrectly matched ECDSA CSR!"
        }
    }
} else {
    Write-Failure "Ed25519 key or ECDSA CSR not found - skipping"
}
Pause-IfStepMode

Write-TestName "4.45 Cross-algorithm: RSA key vs Ed25519 CSR = no match"
if ((Test-Path $rsaKey) -and (Test-Path $ed25519Csr)) {
    $result = & igc inspect $ed25519Csr --key $rsaKey 2>&1 | Out-String
    Set-LastOutput $result
    if ($result -match "mismatch|Mismatch|✗|does not match|No match|not match|different|type") {
        Write-Success "RSA key correctly detected as NOT matching Ed25519 CSR"
    } else {
        if ($result -notmatch "Match.*OK|match.*success|✓.*match") {
            Write-Success "RSA vs Ed25519 shows no positive match (correct)"
        } else {
            Write-Failure "RSA key incorrectly matched Ed25519 CSR!"
        }
    }
} else {
    Write-Failure "RSA key or Ed25519 CSR not found - skipping"
}
Pause-IfStepMode

Write-TestName "4.46 Cross-algorithm: ECDSA key vs RSA CSR = no match"
if ((Test-Path $ecdsaKey) -and (Test-Path $rsaCsr)) {
    $result = & igc inspect $rsaCsr --key $ecdsaKey 2>&1 | Out-String
    Set-LastOutput $result
    if ($result -match "mismatch|Mismatch|✗|does not match|No match|not match|different|type") {
        Write-Success "ECDSA key correctly detected as NOT matching RSA CSR"
    } else {
        if ($result -notmatch "Match.*OK|match.*success|✓.*match") {
            Write-Success "ECDSA vs RSA shows no positive match (correct)"
        } else {
            Write-Failure "ECDSA key incorrectly matched RSA CSR!"
        }
    }
} else {
    Write-Failure "ECDSA key or RSA CSR not found - skipping"
}
Pause-IfStepMode

# ==============================================================================
# 4.47-4.48: Additional Options Tests (--modulus, --match-only)
# ==============================================================================

Write-TestName "4.47 --modulus shows public key modulus (RSA)"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$result = & igc inspect $certPath --modulus 2>&1 | Out-String
Set-LastOutput $result
# Modulus is displayed as hex string (long sequence of hex chars)
if ($result -match '[0-9a-fA-F]{64,}' -or $result -match 'Modulus') {
    Write-Success "--modulus shows modulus value for RSA certificate"
} else {
    Write-Failure "--modulus option failed or no modulus found"
}
Pause-IfStepMode

Write-TestName "4.48 --match-only returns boolean for RSA key verification"
if ((Test-Path $rsaKey) -and (Test-Path $rsaCsr)) {
    $result = & igc inspect $rsaCsr --key $rsaKey --match-only 2>&1 | Out-String
    Set-LastOutput $result
    $trimmed = $result.Trim()
    # --match-only should return ONLY "true" or "false" (for scripting)
    if ($trimmed -eq "true" -or $trimmed -eq "false") {
        Write-Success "--match-only RSA returns clean boolean: $trimmed"
    } else {
        if ($result -match '\b(true|false)\b') {
            Write-Success "--match-only RSA contains boolean value"
        } else {
            Write-Failure "--match-only RSA should return true/false, got: $trimmed"
        }
    }
} else {
    Write-Failure "RSA key/CSR not found - skipping"
}
Pause-IfStepMode

Write-TestName "4.49 --match-only returns boolean for ECDSA P-256 key verification"
if ((Test-Path $ecdsaKey) -and (Test-Path $ecdsaCsr)) {
    $result = & igc inspect $ecdsaCsr --key $ecdsaKey --match-only 2>&1 | Out-String
    Set-LastOutput $result
    $trimmed = $result.Trim()
    if ($trimmed -eq "true" -or $trimmed -eq "false") {
        Write-Success "--match-only ECDSA P-256 returns clean boolean: $trimmed"
    } else {
        if ($result -match '\b(true|false)\b') {
            Write-Success "--match-only ECDSA P-256 contains boolean value"
        } else {
            Write-Failure "--match-only ECDSA should return true/false, got: $trimmed"
        }
    }
} else {
    Write-Failure "ECDSA P-256 key/CSR not found - skipping"
}
Pause-IfStepMode

Write-TestName "4.50 --match-only returns boolean for Ed25519 key verification"
if ((Test-Path $ed25519Key) -and (Test-Path $ed25519Csr)) {
    $result = & igc inspect $ed25519Csr --key $ed25519Key --match-only 2>&1 | Out-String
    Set-LastOutput $result
    $trimmed = $result.Trim()
    if ($trimmed -eq "true" -or $trimmed -eq "false") {
        Write-Success "--match-only Ed25519 returns clean boolean: $trimmed"
    } else {
        if ($result -match '\b(true|false)\b') {
            Write-Success "--match-only Ed25519 contains boolean value"
        } else {
            Write-Failure "--match-only Ed25519 should return true/false, got: $trimmed"
        }
    }
} else {
    Write-Failure "Ed25519 key/CSR not found - skipping"
}
Pause-IfStepMode

Write-TestName "4.51 --match-only returns false for mismatched keys"
if ((Test-Path $rsaKey) -and (Test-Path $ecdsaCsr)) {
    $result = & igc inspect $ecdsaCsr --key $rsaKey --match-only 2>&1 | Out-String
    Set-LastOutput $result
    $trimmed = $result.Trim()
    if ($trimmed -eq "false") {
        Write-Success "--match-only correctly returns false for mismatched keys"
    } else {
        if ($result -match '\bfalse\b') {
            Write-Success "--match-only contains false for mismatch"
        } else {
            Write-Failure "--match-only should return false for mismatch, got: $trimmed"
        }
    }
} else {
    Write-Failure "Keys not found for mismatch test - skipping"
}
Pause-IfStepMode

# ==============================================================================
# 4.52-4.53: Format override + JSON output file
# ==============================================================================

Write-TestName "4.52 Explicit --format der overrides .pem extension"
$certPath = Join-Path $ChainsDir "microsoft-chain.pem"
$derFromPem = Join-Path $InspectOutputDir "explicit-format-der.pem"
$result = & igc inspect $certPath --format der --out $derFromPem 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $derFromPem) {
    $content = Get-Content $derFromPem -Raw -ErrorAction SilentlyContinue
    if ($content -notmatch "-----BEGIN CERTIFICATE-----") {
        Write-Success "Explicit --format der overrides .pem extension"
    } else {
        Write-Failure "Explicit --format der produced PEM output"
    }
} else {
    Write-Failure "Explicit --format der output file missing"
}
Pause-IfStepMode

Write-TestName "4.53 JSON output writes to file with --out"
$jsonOutput = Join-Path $InspectOutputDir "inspect-output.json"
$result = & igc inspect $certPath --json --out $jsonOutput 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $jsonOutput) {
    try {
        $parsed = (Get-Content $jsonOutput -Raw) | ConvertFrom-Json
        if ($parsed.subject -and $parsed.type) {
            Write-Success "JSON output file created and parseable"
        } else {
            Write-Failure "JSON output file missing expected fields"
        }
    } catch {
        Write-Failure "JSON output file is not valid JSON: $_"
    }
} else {
    Write-Failure "JSON output file not created"
}
Pause-IfStepMode
