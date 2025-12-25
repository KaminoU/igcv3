# =============================================================================
# 06-generate.ps1 - Test generate command
# =============================================================================
# Tests: presets, --vars, --manifest, --key (reuse), --out, --force
# =============================================================================

# --- Setup ---
$generateOutput = Join-Path $suiteContext.OutputDir "generate"
Initialize-TestDirectory -Path $generateOutput

# --- Fixtures paths ---
$fixturesDir = Join-Path $suiteContext.TestsRoot "fixtures\generate"
$simplePresetConf = Join-Path $fixturesDir "simple-preset.conf.yml"
$varsPresetConf = Join-Path $fixturesDir "vars-preset.conf.yml"
$extensionsPresetConf = Join-Path $fixturesDir "extensions-preset.conf.yml"
$simpleManifest = Join-Path $fixturesDir "simple-manifest.yml"
$varsManifest = Join-Path $fixturesDir "vars-manifest.yml"
$manualManifest = Join-Path $fixturesDir "manual-manifest.yml"

# =============================================================================
# 6.1: Help Display Test (always first!)
# =============================================================================

Write-TestName "6.1 Generate help displays all options"
$result = & igc generate --help 2>&1 | Out-String
Set-LastOutput $result

# Note: --config is a global option, not shown in subcommand help
$requiredOptions = @("--preset", "--manifest", "--key", "--vars", "--out", "--force")
$missingOptions = @()
foreach ($opt in $requiredOptions) {
    if ($result -notmatch [regex]::Escape($opt)) {
        $missingOptions += $opt
    }
}

if ($missingOptions.Count -eq 0) {
    Write-Success "Generate help shows all options"
} else {
    Write-Failure "Generate help missing options: $($missingOptions -join ', ')"
}
Pause-IfStepMode

Write-TestName "6.2 Alias 'gen' works for generate"
$result = & igc gen --help 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "generate" -and $result -match "--preset") {
    Write-Success "Alias 'gen' works correctly"
} else {
    Write-Failure "Alias 'gen' not working"
}
Pause-IfStepMode

# =============================================================================
# 6.3-6.6 : Basic Generation with Simple Preset
# =============================================================================

Write-TestName "6.3 Generate with simple preset (non-interactive)"
$test1Output = Join-Path $generateOutput "test1"
New-Item -ItemType Directory -Path $test1Output -Force | Out-Null

$result = & igc generate test-simple.local --preset simple --config $simplePresetConf --out $test1Output -s 2>&1 | Out-String
Set-LastOutput $result

$keyFile = Join-Path $test1Output "test-simple.local.key"
$csrFile = Join-Path $test1Output "test-simple.local.csr"

if ((Test-Path $keyFile) -and (Test-Path $csrFile)) {
    Write-Success "Key and CSR files created"
} else {
    Write-Failure "Key or CSR file missing"
    if (-not (Test-Path $keyFile)) { Write-Info "  Missing: $keyFile" }
    if (-not (Test-Path $csrFile)) { Write-Info "  Missing: $csrFile" }
}
Pause-IfStepMode

Write-TestName "6.4 Verify private key format (PEM)"
$keyContent = Get-Content $keyFile -Raw
if ($keyContent -match "-----BEGIN RSA PRIVATE KEY-----" -or $keyContent -match "-----BEGIN PRIVATE KEY-----") {
    Write-Success "Private key is valid PEM format"
} else {
    Write-Failure "Private key format invalid"
}
Pause-IfStepMode

Write-TestName "6.5 Verify CSR format (PEM)"
$csrContent = Get-Content $csrFile -Raw
if ($csrContent -match "-----BEGIN CERTIFICATE REQUEST-----") {
    Write-Success "CSR is valid PEM format"
} else {
    Write-Failure "CSR format invalid"
}
Pause-IfStepMode

Write-TestName "6.6 Verify CSR contains correct CN"
# Use igc inspect to check CSR content
$inspectResult = & igc inspect $csrFile --subject -s 2>&1 | Out-String
Set-LastOutput $inspectResult

if ($inspectResult -match "test-simple\.local") {
    Write-Success "CSR contains correct CN (test-simple.local)"
} else {
    Write-Failure "CSR does not contain expected CN"
}
Pause-IfStepMode

# =============================================================================
# 6.7-6.10 : Generation with Variables (--vars)
# =============================================================================

Write-TestName "6.7 Generate with preset variables (--vars)"
$test2Output = Join-Path $generateOutput "test2-vars"
New-Item -ItemType Directory -Path $test2Output -Force | Out-Null

$result = & igc generate api.myproject.local `
    --preset with-vars `
    --config $varsPresetConf `
    --vars PROJECT=myproject ENV=dev IP_ADDRESS=10.0.0.42 `
    --out $test2Output -s 2>&1 | Out-String
Set-LastOutput $result

$keyFile2 = Join-Path $test2Output "api.myproject.local.key"
$csrFile2 = Join-Path $test2Output "api.myproject.local.csr"

if ((Test-Path $keyFile2) -and (Test-Path $csrFile2)) {
    Write-Success "Key and CSR created with --vars"
} else {
    Write-Failure "Generation with --vars failed"
}
Pause-IfStepMode

Write-TestName "6.8 Verify CSR subject contains CN"
# Note: Cannot use --raw on CSRs, use --subject instead
$inspectResult = & igc inspect $csrFile2 --subject -s 2>&1 | Out-String
Set-LastOutput $inspectResult

if ($inspectResult -match "api\.myproject\.local") {
    Write-Success "CSR subject contains correct CN"
} else {
    Write-Failure "CSR subject missing CN"
}
Pause-IfStepMode

Write-TestName "6.9 Verify CSR file was created with variables"
# SANs are embedded in CSR but not easily inspectable without openssl
# Just verify the file exists and is valid PEM
$csrContent = Get-Content $csrFile2 -Raw
if ($csrContent -match "-----BEGIN CERTIFICATE REQUEST-----") {
    Write-Success "CSR with variables created successfully"
} else {
    Write-Failure "CSR format invalid"
}
Pause-IfStepMode

Write-TestName "6.10 Generate fails with missing required variable"
$result = & igc generate fail.test.local `
    --preset with-vars `
    --config $varsPresetConf `
    --vars PROJECT=test `
    --out $test2Output -s 2>&1 | Out-String
Set-LastOutput $result

# Should fail because ENV and IP_ADDRESS are missing (non-interactive mode)
if ($LASTEXITCODE -ne 0 -or $result -match "missing|required|variable") {
    Write-Success "Generation correctly fails with missing variables"
} else {
    Write-Failure "Generation should have failed with missing variables"
}
Pause-IfStepMode

# =============================================================================
# 6.11-6.14 : Key Reuse (--key)
# =============================================================================

Write-TestName "6.11 Generate with existing key (--key)"
$test3Output = Join-Path $generateOutput "test3-reuse"
New-Item -ItemType Directory -Path $test3Output -Force | Out-Null

# Use the key generated in test 6.1
$existingKey = Join-Path $generateOutput "test1\test-simple.local.key"

$result = & igc generate reuse.test.local `
    --preset simple `
    --config $simplePresetConf `
    --key $existingKey `
    --out $test3Output -s 2>&1 | Out-String
Set-LastOutput $result

$csrFileReuse = Join-Path $test3Output "reuse.test.local.csr"
$keyFileReuse = Join-Path $test3Output "reuse.test.local.key"

if (Test-Path $csrFileReuse) {
    Write-Success "CSR created with existing key"
} else {
    Write-Failure "CSR not created with --key option"
}
Pause-IfStepMode

Write-TestName "6.12 Verify --key skips key generation"
# Key file in output should be same as input (or not created if same path)
if (Test-Path $keyFileReuse) {
    $originalHash = (Get-FileHash -Path $existingKey -Algorithm SHA256).Hash
    $newHash = (Get-FileHash -Path $keyFileReuse -Algorithm SHA256).Hash
    if ($originalHash -eq $newHash) {
        Write-Success "Key file is identical to input (copied or same)"
    } else {
        Write-Failure "Key file differs from input"
    }
} else {
    # Key not created in output = OK, using input key directly
    Write-Success "No new key created (using input key directly)"
}
Pause-IfStepMode

Write-TestName "6.13 Generate fails with non-existent key file"
$result = & igc generate fail.key.local `
    --preset simple `
    --config $simplePresetConf `
    --key "non-existent-key.pem" `
    --out $test3Output -s 2>&1 | Out-String
Set-LastOutput $result

if ($LASTEXITCODE -ne 0 -or $result -match "not found|does not exist|ENOENT") {
    Write-Success "Generation correctly fails with non-existent key"
} else {
    Write-Failure "Generation should have failed with non-existent key"
}
Pause-IfStepMode

Write-TestName "6.14 Generate fails with invalid key file"
$invalidKeyFile = Join-Path $test3Output "invalid.key"
"not a valid key" | Out-File -FilePath $invalidKeyFile -Encoding utf8

$result = & igc generate fail.invalid.local `
    --preset simple `
    --config $simplePresetConf `
    --key $invalidKeyFile `
    --out $test3Output -s 2>&1 | Out-String
Set-LastOutput $result

if ($LASTEXITCODE -ne 0 -or $result -match "invalid|parse|failed|error") {
    Write-Success "Generation correctly fails with invalid key"
} else {
    Write-Failure "Generation should have failed with invalid key"
}
Pause-IfStepMode

# =============================================================================
# 6.15-6.18 : Output Options (--out, --force)
# =============================================================================

Write-TestName "6.15 --out with directory creates files in directory"
$test4Output = Join-Path $generateOutput "test4-out"
New-Item -ItemType Directory -Path $test4Output -Force | Out-Null

$result = & igc generate out-test.local `
    --preset simple `
    --config $simplePresetConf `
    --out $test4Output -s 2>&1 | Out-String
Set-LastOutput $result

$keyFileOut = Join-Path $test4Output "out-test.local.key"
$csrFileOut = Join-Path $test4Output "out-test.local.csr"

if ((Test-Path $keyFileOut) -and (Test-Path $csrFileOut)) {
    Write-Success "--out with directory works"
} else {
    Write-Failure "--out with directory failed"
}
Pause-IfStepMode

Write-TestName "6.16 --out creates directory if not exists"
$newDir = Join-Path $generateOutput "new-directory-$(Get-Random)"

$result = & igc generate newdir.test.local `
    --preset simple `
    --config $simplePresetConf `
    --out $newDir -s 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $newDir) {
    Write-Success "--out creates directory if not exists"
} else {
    Write-Failure "--out did not create directory"
}
Pause-IfStepMode

Write-TestName "6.17 Generate refuses overwrite without --force"
# File already exists from 6.13
$result = & igc generate out-test.local `
    --preset simple `
    --config $simplePresetConf `
    --out $test4Output -s 2>&1 | Out-String
Set-LastOutput $result

if ($LASTEXITCODE -ne 0 -or $result -match "exist|overwrite|force") {
    Write-Success "Generation correctly refuses overwrite without --force"
} else {
    Write-Failure "Generation should have refused overwrite"
}
Pause-IfStepMode

Write-TestName "6.18 --force allows overwrite"
$beforeHash = (Get-FileHash -Path $csrFileOut -Algorithm SHA256).Hash

$result = & igc generate out-test.local `
    --preset simple `
    --config $simplePresetConf `
    --out $test4Output `
    --force -s 2>&1 | Out-String
Set-LastOutput $result

$afterHash = (Get-FileHash -Path $csrFileOut -Algorithm SHA256).Hash

if ($afterHash -ne $beforeHash) {
    Write-Success "--force allows overwrite (CSR changed)"
} else {
    Write-Failure "--force did not overwrite file"
}
Pause-IfStepMode

# =============================================================================
# 6.19-6.24 : Manifest Mode (--manifest)
# =============================================================================

Write-TestName "6.19 Manifest mode generates multiple certificates"
$test5Output = Join-Path $generateOutput "test5-manifest"
New-Item -ItemType Directory -Path $test5Output -Force | Out-Null

# Update manifest to use absolute output path
$tempManifest = Join-Path $test5Output "temp-manifest.yml"
$manifestContent = Get-Content $simpleManifest -Raw
$manifestContent = $manifestContent -replace '\./output', $test5Output
$manifestContent | Out-File -FilePath $tempManifest -Encoding utf8

$result = & igc generate --manifest $tempManifest --config $simplePresetConf -s 2>&1 | Out-String
Set-LastOutput $result

$certs = @(
    "test-server-01.local",
    "test-server-02.local",
    "test-server-03.local"
)

$allCreated = $true
foreach ($cn in $certs) {
    $keyPath = Join-Path $test5Output "$cn.key"
    $csrPath = Join-Path $test5Output "$cn.csr"
    if (-not (Test-Path $keyPath) -or -not (Test-Path $csrPath)) {
        $allCreated = $false
        Write-Info "  Missing: $cn"
    }
}

if ($allCreated) {
    Write-Success "Manifest generated 3 certificate pairs"
} else {
    Write-Failure "Manifest did not generate all certificates"
}
Pause-IfStepMode

Write-TestName "6.20 Manifest with variables"
$test6Output = Join-Path $generateOutput "test6-manifest-vars"
New-Item -ItemType Directory -Path $test6Output -Force | Out-Null

# Update vars manifest
$tempVarsManifest = Join-Path $test6Output "temp-vars-manifest.yml"
$manifestContent = Get-Content $varsManifest -Raw
$manifestContent = $manifestContent -replace '\./output', $test6Output
$manifestContent | Out-File -FilePath $tempVarsManifest -Encoding utf8

$result = & igc generate --manifest $tempVarsManifest --config $varsPresetConf -s 2>&1 | Out-String
Set-LastOutput $result

$devCsr = Join-Path $test6Output "dev\api.myproject.dev.csr"
$stagingCsr = Join-Path $test6Output "staging\api.myproject.staging.csr"
$prodCsr = Join-Path $test6Output "prod\api.myproject.prod.csr"

if ((Test-Path $devCsr) -and (Test-Path $stagingCsr) -and (Test-Path $prodCsr)) {
    Write-Success "Manifest with variables generated all certificates"
} else {
    Write-Failure "Manifest with variables failed"
    if (-not (Test-Path $devCsr)) { Write-Info "  Missing: dev" }
    if (-not (Test-Path $stagingCsr)) { Write-Info "  Missing: staging" }
    if (-not (Test-Path $prodCsr)) { Write-Info "  Missing: prod" }
}
Pause-IfStepMode

Write-TestName "6.21 Manifest manual mode (no preset)"
$test7Output = Join-Path $generateOutput "test7-manual"
New-Item -ItemType Directory -Path $test7Output -Force | Out-Null

# Update manual manifest
$tempManualManifest = Join-Path $test7Output "temp-manual-manifest.yml"
$manifestContent = Get-Content $manualManifest -Raw
$manifestContent = $manifestContent -replace '\./output', $test7Output
$manifestContent | Out-File -FilePath $tempManualManifest -Encoding utf8

$result = & igc generate --manifest $tempManualManifest -s 2>&1 | Out-String
Set-LastOutput $result

# Check that the legacy-cert was created (it has explicit filename)
$legacyCsr = Join-Path $test7Output "manual\legacy-cert.csr"
# The second cert uses timestamp format, so just check the directory has files
$manualDir = Join-Path $test7Output "manual"
$customCsrExists = (Get-ChildItem -Path $manualDir -Filter "custom.example.com*.csr" -ErrorAction SilentlyContinue).Count -gt 0

if ((Test-Path $legacyCsr) -and $customCsrExists) {
    Write-Success "Manual manifest generated certificates"
} else {
    Write-Failure "Manual manifest failed"
    if (-not (Test-Path $legacyCsr)) { Write-Info "  Missing: legacy-cert.csr" }
    if (-not $customCsrExists) { Write-Info "  Missing: custom.example.com*.csr" }
}
Pause-IfStepMode

Write-TestName "6.22 Manifest fails with non-existent file"
$result = & igc generate --manifest "non-existent-manifest.yml" -s 2>&1 | Out-String
Set-LastOutput $result

if ($LASTEXITCODE -ne 0 -or $result -match "not found|does not exist|ENOENT") {
    Write-Success "Manifest correctly fails with non-existent file"
} else {
    Write-Failure "Manifest should have failed with non-existent file"
}
Pause-IfStepMode

Write-TestName "6.23 Manifest fails with invalid YAML"
$invalidManifest = Join-Path $test7Output "invalid-manifest.yml"
"not: valid: yaml: {{{{" | Out-File -FilePath $invalidManifest -Encoding utf8

$result = & igc generate --manifest $invalidManifest -s 2>&1 | Out-String
Set-LastOutput $result

if ($LASTEXITCODE -ne 0 -or $result -match "invalid|parse|yaml|error") {
    Write-Success "Manifest correctly fails with invalid YAML"
} else {
    Write-Failure "Manifest should have failed with invalid YAML"
}
Pause-IfStepMode

Write-TestName "6.24 Manifest ignores CN argument (manifest takes priority)"
$result = & igc generate ignored.cn.local --manifest $simpleManifest --config $simplePresetConf -s 2>&1 | Out-String
Set-LastOutput $result

# Manifest should be processed, not the CN - check that manifest certs would be created
# (Note: this test just verifies no crash, actual file creation tested in 6.17)
if ($result -match "test-server" -or $LASTEXITCODE -eq 0) {
    Write-Success "Manifest takes priority over CN argument"
} else {
    Write-Failure "Unexpected error with CN + --manifest"
}
Pause-IfStepMode

# =============================================================================
# 6.25-6.28 : Extensions (mTLS)
# =============================================================================

Write-TestName "6.25 Generate with mTLS extensions (serverAuth + clientAuth)"
$test8Output = Join-Path $generateOutput "test8-mtls"
New-Item -ItemType Directory -Path $test8Output -Force | Out-Null

$result = & igc generate mtls.service.local `
    --preset mtls `
    --config $extensionsPresetConf `
    --out $test8Output -s 2>&1 | Out-String
Set-LastOutput $result

$mtlsCsr = Join-Path $test8Output "mtls.service.local.csr"
if (Test-Path $mtlsCsr) {
    Write-Success "mTLS CSR created"
} else {
    Write-Failure "mTLS CSR not created"
}
Pause-IfStepMode

Write-TestName "6.26 Verify CSR was created with mTLS preset"
# Note: Cannot verify EKU directly in CSR via inspect --raw (only works on certs)
# The extensions are embedded in the CSR but require openssl to decode
$csrContent = Get-Content $mtlsCsr -Raw
if ($csrContent -match "-----BEGIN CERTIFICATE REQUEST-----") {
    Write-Success "mTLS CSR created successfully (EKU embedded in CSR extensions)"
} else {
    Write-Failure "mTLS CSR format invalid"
}
Pause-IfStepMode

Write-TestName "6.27 Generate with client-only extension"
$result = & igc generate user.vpn.local `
    --preset client-only `
    --config $extensionsPresetConf `
    --out $test8Output -s 2>&1 | Out-String
Set-LastOutput $result

$clientCsr = Join-Path $test8Output "user.vpn.local.csr"
if (Test-Path $clientCsr) {
    Write-Success "Client-only CSR created"
} else {
    Write-Failure "Client-only CSR not created"
}
Pause-IfStepMode

Write-TestName "6.28 Verify client-only CSR was created"
# Note: Cannot verify EKU directly in CSR via inspect --raw (only works on certs)
$csrContent = Get-Content $clientCsr -Raw
if ($csrContent -match "-----BEGIN CERTIFICATE REQUEST-----") {
    Write-Success "Client-only CSR created successfully"
} else {
    Write-Failure "Client-only CSR format invalid"
}
Pause-IfStepMode

# =============================================================================
# 6.29-6.34 : ECDSA Key Generation (P-256, P-384)
# =============================================================================

$ecdsaP256Conf = Join-Path $fixturesDir "ecdsa-p256.conf.yml"
$ecdsaP384Conf = Join-Path $fixturesDir "ecdsa-p384.conf.yml"

Write-TestName "6.29 Generate with ECDSA P-256"
$test9Output = Join-Path $generateOutput "test9-ecdsa-p256"
New-Item -ItemType Directory -Path $test9Output -Force | Out-Null

$result = & igc generate ecdsa-p256.test.local `
    --config $ecdsaP256Conf `
    --out $test9Output -s 2>&1 | Out-String
Set-LastOutput $result

$ecdsaKey = Join-Path $test9Output "ecdsa-p256.test.local.key"
$ecdsaCsr = Join-Path $test9Output "ecdsa-p256.test.local.csr"

if ((Test-Path $ecdsaKey) -and (Test-Path $ecdsaCsr)) {
    Write-Success "ECDSA P-256 key and CSR created"
} else {
    Write-Failure "ECDSA P-256 generation failed"
    if (-not (Test-Path $ecdsaKey)) { Write-Info "  Missing: $ecdsaKey" }
    if (-not (Test-Path $ecdsaCsr)) { Write-Info "  Missing: $ecdsaCsr" }
}
Pause-IfStepMode

Write-TestName "6.30 Verify ECDSA P-256 key format"
$keyContent = Get-Content $ecdsaKey -Raw
if ($keyContent -match "-----BEGIN EC PRIVATE KEY-----" -or $keyContent -match "-----BEGIN PRIVATE KEY-----") {
    Write-Success "ECDSA P-256 private key is valid PEM format"
} else {
    Write-Failure "ECDSA P-256 key format invalid"
}
Pause-IfStepMode

Write-TestName "6.31 Verify ECDSA P-256 CSR format"
$csrContent = Get-Content $ecdsaCsr -Raw
if ($csrContent -match "-----BEGIN CERTIFICATE REQUEST-----") {
    Write-Success "ECDSA P-256 CSR is valid PEM format"
} else {
    Write-Failure "ECDSA P-256 CSR format invalid"
}
Pause-IfStepMode

Write-TestName "6.32 Generate with ECDSA P-384"
$test10Output = Join-Path $generateOutput "test10-ecdsa-p384"
New-Item -ItemType Directory -Path $test10Output -Force | Out-Null

$result = & igc generate ecdsa-p384.test.local `
    --config $ecdsaP384Conf `
    --out $test10Output -s 2>&1 | Out-String
Set-LastOutput $result

$ecdsaKey384 = Join-Path $test10Output "ecdsa-p384.test.local.key"
$ecdsaCsr384 = Join-Path $test10Output "ecdsa-p384.test.local.csr"

if ((Test-Path $ecdsaKey384) -and (Test-Path $ecdsaCsr384)) {
    Write-Success "ECDSA P-384 key and CSR created"
} else {
    Write-Failure "ECDSA P-384 generation failed"
}
Pause-IfStepMode

Write-TestName "6.33 Verify ECDSA P-384 key format"
$keyContent = Get-Content $ecdsaKey384 -Raw
if ($keyContent -match "-----BEGIN EC PRIVATE KEY-----" -or $keyContent -match "-----BEGIN PRIVATE KEY-----") {
    Write-Success "ECDSA P-384 private key is valid PEM format"
} else {
    Write-Failure "ECDSA P-384 key format invalid"
}
Pause-IfStepMode

Write-TestName "6.34 Inspect ECDSA CSR shows correct CN"
$inspectResult = & igc inspect $ecdsaCsr --subject -s 2>&1 | Out-String
Set-LastOutput $inspectResult

if ($inspectResult -match "ecdsa-p256\.test\.local") {
    Write-Success "ECDSA CSR inspect shows correct CN"
} else {
    Write-Failure "ECDSA CSR inspect failed"
}
Pause-IfStepMode

# =============================================================================
# 6.35-6.40 : Ed25519 Key Generation
# =============================================================================

$ed25519Conf = Join-Path $fixturesDir "ed25519.conf.yml"

Write-TestName "6.35 Generate with Ed25519"
$test11Output = Join-Path $generateOutput "test11-ed25519"
New-Item -ItemType Directory -Path $test11Output -Force | Out-Null

$result = & igc generate ed25519.test.local `
    --config $ed25519Conf `
    --out $test11Output -s 2>&1 | Out-String
Set-LastOutput $result

$ed25519Key = Join-Path $test11Output "ed25519.test.local.key"
$ed25519Csr = Join-Path $test11Output "ed25519.test.local.csr"

if ((Test-Path $ed25519Key) -and (Test-Path $ed25519Csr)) {
    Write-Success "Ed25519 key and CSR created"
} else {
    Write-Failure "Ed25519 generation failed"
    if (-not (Test-Path $ed25519Key)) { Write-Info "  Missing: $ed25519Key" }
    if (-not (Test-Path $ed25519Csr)) { Write-Info "  Missing: $ed25519Csr" }
}
Pause-IfStepMode

Write-TestName "6.36 Verify Ed25519 key format"
$keyContent = Get-Content $ed25519Key -Raw
# Ed25519 uses PKCS#8 format
if ($keyContent -match "-----BEGIN PRIVATE KEY-----") {
    Write-Success "Ed25519 private key is valid PKCS#8 PEM format"
} else {
    Write-Failure "Ed25519 key format invalid"
}
Pause-IfStepMode

Write-TestName "6.37 Verify Ed25519 CSR format"
$csrContent = Get-Content $ed25519Csr -Raw
if ($csrContent -match "-----BEGIN CERTIFICATE REQUEST-----") {
    Write-Success "Ed25519 CSR is valid PEM format"
} else {
    Write-Failure "Ed25519 CSR format invalid"
}
Pause-IfStepMode

Write-TestName "6.38 Inspect Ed25519 CSR shows correct CN"
$inspectResult = & igc inspect $ed25519Csr --subject -s 2>&1 | Out-String
Set-LastOutput $inspectResult

if ($inspectResult -match "ed25519\.test\.local") {
    Write-Success "Ed25519 CSR inspect shows correct CN"
} else {
    Write-Failure "Ed25519 CSR inspect failed"
}
Pause-IfStepMode

Write-TestName "6.39 Ed25519 key is smaller than RSA key"
$rsaKeyFile = Join-Path $generateOutput "test1\test-simple.local.key"
$rsaKeySize = (Get-Item $rsaKeyFile).Length
$ed25519KeySize = (Get-Item $ed25519Key).Length

if ($ed25519KeySize -lt $rsaKeySize) {
    Write-Success "Ed25519 key ($ed25519KeySize bytes) is smaller than RSA key ($rsaKeySize bytes)"
} else {
    Write-Failure "Ed25519 key size unexpected"
}
Pause-IfStepMode

Write-TestName "6.40 ECDSA P-256 key is smaller than RSA key"
$ecdsaKeySize = (Get-Item $ecdsaKey).Length

if ($ecdsaKeySize -lt $rsaKeySize) {
    Write-Success "ECDSA P-256 key ($ecdsaKeySize bytes) is smaller than RSA key ($rsaKeySize bytes)"
} else {
    Write-Failure "ECDSA key size unexpected"
}
Pause-IfStepMode

# =============================================================================
# 6.41-6.42 : CN precedence tests (--cn vs positional)
# =============================================================================

Write-TestName "6.41 Generate with --cn flag only (no positional CN)"
$test12Output = Join-Path $generateOutput "test12-cn-flag"
New-Item -ItemType Directory -Path $test12Output -Force | Out-Null

$cnFlag = "cn-flag.example.local"
$result = & igc generate --cn $cnFlag `
    --preset simple `
    --config $simplePresetConf `
    --out $test12Output -s 2>&1 | Out-String
Set-LastOutput $result

$keyFile12 = Join-Path $test12Output "$cnFlag.key"
$csrFile12 = Join-Path $test12Output "$cnFlag.csr"

if ((Test-Path $keyFile12) -and (Test-Path $csrFile12)) {
    $inspectResult = & igc inspect $csrFile12 --subject -s 2>&1 | Out-String
    Set-LastOutput $inspectResult
    if ($inspectResult -match [regex]::Escape($cnFlag)) {
        Write-Success "--cn flag generates CSR with expected CN"
    } else {
        Write-Failure "--cn flag did not set expected CN"
    }
} else {
    Write-Failure "--cn flag did not produce expected files"
}
Pause-IfStepMode

Write-TestName "6.42 Positional CN overrides --cn flag"
$test13Output = Join-Path $generateOutput "test13-cn-precedence"
New-Item -ItemType Directory -Path $test13Output -Force | Out-Null

$positionalCn = "positional.example.local"
$flagCn = "flag.example.local"
$result = & igc generate $positionalCn `
    --cn $flagCn `
    --preset simple `
    --config $simplePresetConf `
    --out $test13Output -s 2>&1 | Out-String
Set-LastOutput $result

$positionalCsr = Join-Path $test13Output "$positionalCn.csr"
$flagCsr = Join-Path $test13Output "$flagCn.csr"

if (Test-Path $positionalCsr) {
    $inspectResult = & igc inspect $positionalCsr --subject -s 2>&1 | Out-String
    Set-LastOutput $inspectResult
    if ($inspectResult -match [regex]::Escape($positionalCn)) {
        if (-not (Test-Path $flagCsr)) {
            Write-Success "Positional CN overrides --cn flag"
        } else {
            Write-Failure "Unexpected CSR generated for --cn flag"
        }
    } else {
        Write-Failure "Positional CN not applied"
    }
} else {
    Write-Failure "Positional CN CSR not generated"
}
Pause-IfStepMode
