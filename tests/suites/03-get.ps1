# =============================================================================
# 03-get.ps1 - Test get command (remote certificate retrieval)
# =============================================================================
# Tests: basic retrieval, --port, --chain, --out, error handling
# =============================================================================

# --- Setup ---
$getOutput = Join-Path $suiteContext.OutputDir "get"
Initialize-TestDirectory -Path $getOutput

# --- Test hosts ---
$hostECDSA = "google.com"           # ECDSA certificate
$hostRSA = "amazon.com"             # RSA certificate
$hostMicrosoft = "microsoft.com"    # RSA certificate
$hostLetsEncrypt = "acme-v02.api.letsencrypt.org"  # Let's Encrypt API
$hostIMAP = "imap.gmail.com"        # Port 993 (IMAP over TLS)

# =============================================================================
# 3.1: Help Display Test (always first!)
# =============================================================================

Write-TestName "3.1 Get command help displays all options"
$result = & igc get --help 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "--port" -and $result -match "--chain" -and $result -match "--out") {
    Write-Success "Get command help displays all options"
} else {
    Write-Failure "Get command help missing options"
}
Pause-IfStepMode

# =============================================================================
# 3.2-3.4 : Basic certificate retrieval (different cert types)
# =============================================================================

Write-TestName "3.2 Get certificate from Google (ECDSA)"
$result = & igc get $hostECDSA 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "Subject:" -and $result -match "google" -and $result -match "Valid") {
    Write-Success "ECDSA certificate retrieved from $hostECDSA"
} else {
    Write-Failure "Failed to retrieve certificate from $hostECDSA"
}
Pause-IfStepMode

Write-TestName "3.3 Get certificate from Amazon (RSA)"
$result = & igc get $hostRSA 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "Subject:" -and $result -match "amazon" -and $result -match "Valid") {
    Write-Success "RSA certificate retrieved from $hostRSA"
} else {
    Write-Failure "Failed to retrieve certificate from $hostRSA"
}
Pause-IfStepMode

Write-TestName "3.4 Get certificate from Microsoft (RSA)"
$result = & igc get $hostMicrosoft 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "Subject:" -and $result -match "microsoft" -and $result -match "Valid") {
    Write-Success "RSA certificate retrieved from $hostMicrosoft"
} else {
    Write-Failure "Failed to retrieve certificate from $hostMicrosoft"
}
Pause-IfStepMode

# =============================================================================
# 3.5-3.6 : --port option (explicit port)
# =============================================================================

Write-TestName "3.5 Get certificate with explicit --port 443"
$result = & igc get $hostECDSA --port 443 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "Subject:" -and $result -match "Valid") {
    Write-Success "Certificate retrieved with explicit port 443"
} else {
    Write-Failure "Failed with explicit port 443"
}
Pause-IfStepMode

Write-TestName "3.6 Get certificate from IMAP server (port 993)"
$result = & igc get $hostIMAP --port 993 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "Subject:" -and $result -match "imap|gmail" -and $result -match "Valid") {
    Write-Success "Certificate retrieved from IMAP port 993"
} else {
    Write-Failure "Failed to retrieve from IMAP port 993"
}
Pause-IfStepMode

# =============================================================================
# 3.7-3.8 : --chain option (full chain retrieval via AIA)
# =============================================================================

Write-TestName "3.7 Get certificate chain from Google"
$result = & igc get $hostECDSA --chain 2>&1 | Out-String
Set-LastOutput $result

# Chain reconstruction shows "✔ Retrieved:" for each parent CA downloaded via AIA
$retrievedCount = ([regex]::Matches($result, "✔ Retrieved:")).Count
if ($retrievedCount -ge 1 -and $result -match "Chain Reconstruction") {
    Write-Success "Certificate chain retrieved via AIA ($($retrievedCount + 1) certificates total)"
} else {
    Write-Failure "Chain not retrieved via AIA"
}
Pause-IfStepMode

Write-TestName "3.8 Get certificate chain from Amazon"
$result = & igc get $hostRSA --chain 2>&1 | Out-String
Set-LastOutput $result

$retrievedCount = ([regex]::Matches($result, "✔ Retrieved:")).Count
if ($retrievedCount -ge 1 -and $result -match "Chain Reconstruction") {
    Write-Success "Certificate chain retrieved via AIA ($($retrievedCount + 1) certificates total)"
} else {
    Write-Failure "Chain not retrieved via AIA"
}
Pause-IfStepMode

# =============================================================================
# 3.9-3.11 : --out option (save to file)
# =============================================================================

Write-TestName "3.9 Save certificate to file (--out)"
$outFile = Join-Path $getOutput "google-cert.pem"
$result = & igc get $hostECDSA --out $outFile 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $outFile) {
    $content = Get-Content $outFile -Raw
    if ($content -match "-----BEGIN CERTIFICATE-----") {
        Write-Success "Certificate saved to file in PEM format"
        $fileSize = (Get-Item $outFile).Length
        Write-Info "  File: google-cert.pem ($fileSize bytes)"
    } else {
        Write-Failure "File created but not valid PEM format"
    }
} else {
    Write-Failure "Output file was not created"
}
Pause-IfStepMode

Write-TestName "3.10 Save certificate chain to file (--chain --out)"
$chainFile = Join-Path $getOutput "google-chain.pem"
$result = & igc get $hostECDSA --chain --out $chainFile 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $chainFile) {
    $content = Get-Content $chainFile -Raw
    $certCount = ([regex]::Matches($content, "-----BEGIN CERTIFICATE-----")).Count
    if ($certCount -ge 2) {
        Write-Success "Certificate chain saved to file ($certCount certificates)"
        $fileSize = (Get-Item $chainFile).Length
        Write-Info "  File: google-chain.pem ($fileSize bytes)"
    } else {
        Write-Failure "Chain file has only $certCount certificate"
    }
} else {
    Write-Failure "Chain file was not created"
}
Pause-IfStepMode

Write-TestName "3.11 Save IMAP certificate to file (--port --out)"
$imapFile = Join-Path $getOutput "imap-cert.pem"
$result = & igc get $hostIMAP --port 993 --out $imapFile 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $imapFile) {
    $content = Get-Content $imapFile -Raw
    if ($content -match "-----BEGIN CERTIFICATE-----") {
        Write-Success "IMAP certificate saved to file"
        $fileSize = (Get-Item $imapFile).Length
        Write-Info "  File: imap-cert.pem ($fileSize bytes)"
    } else {
        Write-Failure "IMAP file not valid PEM format"
    }
} else {
    Write-Failure "IMAP output file was not created"
}
Pause-IfStepMode

# =============================================================================
# 3.12-3.13 : Error handling
# =============================================================================

Write-TestName "3.12 Invalid hostname should fail gracefully"
$result = & igc get "invalid.hostname.nonexistent.tld" 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "error|ENOTFOUND|unable|failed|Error" -or $LASTEXITCODE -ne 0) {
    Write-Success "Invalid hostname handled gracefully"
} else {
    Write-Failure "Invalid hostname should produce an error"
}
Pause-IfStepMode

Write-TestName "3.13 Invalid port should fail gracefully"
$result = & igc get $hostECDSA --port 12345 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "error|ECONNREFUSED|timeout|unable|failed|Error" -or $LASTEXITCODE -ne 0) {
    Write-Success "Invalid port handled gracefully"
} else {
    Write-Failure "Invalid port should produce an error"
}
Pause-IfStepMode

# NOTE: Test 3.13 removed - `igc get` without URL now enters interactive mode
# instead of showing an error (hybrid CLI behavior)

# =============================================================================
# 3.14 : Special cases
# =============================================================================

Write-TestName "3.14 Get certificate from Let's Encrypt API"
$result = & igc get $hostLetsEncrypt 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "Subject:" -and $result -match "letsencrypt|Let's Encrypt|E5|E6|R3|R10|R11" -and $result -match "Valid") {
    Write-Success "Let's Encrypt API certificate retrieved"
} else {
    Write-Failure "Failed to retrieve Let's Encrypt certificate"
}
Pause-IfStepMode

# =============================================================================
# 3.15-3.18 : Chain generation (dynamic chains for inspect tests)
# =============================================================================
# These tests generate certificate chains that will be used by 04-inspect.ps1
# to validate AKI/SKI chain integrity. These are DYNAMIC (regenerated each run)
# because certificates expire. Static test fixtures are in tests/fixtures/

$chainsDir = Join-Path $suiteContext.OutputDir "chains"
Initialize-TestDirectory -Path $chainsDir

Write-TestName "3.15 Generate Google chain fixture (ECDSA)"
$googleChain = Join-Path $chainsDir "google-chain.pem"
$result = & igc get $hostECDSA --chain --out $googleChain 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $googleChain) {
    $content = Get-Content $googleChain -Raw
    $certCount = ([regex]::Matches($content, "-----BEGIN CERTIFICATE-----")).Count
    if ($certCount -ge 2) {
        Write-Success "Google chain fixture created ($certCount certificates)"
        Write-Info "  Chain: chains/google-chain.pem"
    } else {
        Write-Failure "Google chain has only $certCount certificate"
    }
} else {
    Write-Failure "Google chain fixture not created"
}
Pause-IfStepMode

Write-TestName "3.16 Generate Amazon.fr chain fixture (RSA, long chain)"
$amazonFrChain = Join-Path $chainsDir "amazon-fr-chain.pem"
$result = & igc get "amazon.fr" --chain --out $amazonFrChain 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $amazonFrChain) {
    $content = Get-Content $amazonFrChain -Raw
    $certCount = ([regex]::Matches($content, "-----BEGIN CERTIFICATE-----")).Count
    if ($certCount -ge 3) {
        Write-Success "Amazon.fr chain fixture created ($certCount certificates - long chain)"
        Write-Info "  Chain: chains/amazon-fr-chain.pem"
    } else {
        Write-Failure "Amazon.fr chain has only $certCount certificates (expected 3+)"
    }
} else {
    Write-Failure "Amazon.fr chain fixture not created"
}
Pause-IfStepMode

Write-TestName "3.17 Generate Microsoft chain fixture (RSA)"
$microsoftChain = Join-Path $chainsDir "microsoft-chain.pem"
$result = & igc get $hostMicrosoft --chain --out $microsoftChain 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $microsoftChain) {
    $content = Get-Content $microsoftChain -Raw
    $certCount = ([regex]::Matches($content, "-----BEGIN CERTIFICATE-----")).Count
    if ($certCount -ge 2) {
        Write-Success "Microsoft chain fixture created ($certCount certificates)"
        Write-Info "  Chain: chains/microsoft-chain.pem"
    } else {
        Write-Failure "Microsoft chain has only $certCount certificate"
    }
} else {
    Write-Failure "Microsoft chain fixture not created"
}
Pause-IfStepMode

Write-TestName "3.18 Generate Let's Encrypt chain fixture (ECDSA)"
$letsEncryptChain = Join-Path $chainsDir "letsencrypt-chain.pem"
$result = & igc get $hostLetsEncrypt --chain --out $letsEncryptChain 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $letsEncryptChain) {
    $content = Get-Content $letsEncryptChain -Raw
    $certCount = ([regex]::Matches($content, "-----BEGIN CERTIFICATE-----")).Count
    if ($certCount -ge 2) {
        Write-Success "Let's Encrypt chain fixture created ($certCount certificates)"
        Write-Info "  Chain: chains/letsencrypt-chain.pem"
    } else {
        Write-Failure "Let's Encrypt chain has only $certCount certificate"
    }
} else {
    Write-Failure "Let's Encrypt chain fixture not created"
}
Pause-IfStepMode

# =============================================================================
# 3.19-3.20 : Output format + port precedence
# =============================================================================

Write-TestName "3.19 Save certificate as DER when --out ends with .der"
$derFile = Join-Path $getOutput "google-cert.der"
$result = & igc get $hostECDSA --out $derFile 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $derFile) {
    $content = Get-Content $derFile -Raw -ErrorAction SilentlyContinue
    if ($content -notmatch "-----BEGIN CERTIFICATE-----") {
        Write-Success "Certificate saved in DER format"
    } else {
        Write-Failure "DER output appears to be PEM"
    }
} else {
    Write-Failure "DER output file was not created"
}
Pause-IfStepMode

Write-TestName "3.20 Host:port is parsed and used without --port"
$hostWithPort = "$($hostECDSA):443"
$result = & igc get $hostWithPort 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "Subject:" -and $result -match "google" -and $result -match "Valid") {
    Write-Success "Host:port parsed and used as expected"
} else {
    Write-Failure "Host:port was not parsed or used correctly"
}
Pause-IfStepMode

Write-TestName "3.21 Host:port conflicts with --port and fails fast"
$conflictTarget = "$($hostECDSA):443"
$result = & igc get $conflictTarget --port 993 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "Conflicting ports" -or $result -match "conflict" -or $LASTEXITCODE -ne 0) {
    Write-Success "Conflicting port inputs are rejected"
} else {
    Write-Failure "Conflicting port inputs should be rejected"
}
Pause-IfStepMode
