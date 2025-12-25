# =============================================================================
# 02-scaffold.ps1 - Test scaffold command
# =============================================================================
# Tests: --template all/config/chain/manifest, --force, --out (directory or file path)
# =============================================================================

# --- Setup ---
$scaffoldOutput = Join-Path $suiteContext.OutputDir "scaffold"
Initialize-TestDirectory -Path $scaffoldOutput

# =============================================================================
# 2.1: Help Display Test (always first!)
# =============================================================================

Write-TestName "2.1 Scaffold help displays all options"
$result = & igc scaffold --help 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "--template" -and $result -match "--out" -and $result -match "--force") {
    Write-Success "Scaffold help shows all options"
} else {
    Write-Failure "Scaffold help missing options"
}
Pause-IfStepMode

# =============================================================================
# 2.2-2.4 : --template config (single file + no overwrite + force)
# =============================================================================

Write-TestName "2.2 Scaffold --template config"
$configOutput = Join-Path $scaffoldOutput "config-only"
New-Item -ItemType Directory -Path $configOutput -Force | Out-Null

$result = & igc scaffold --template config --out $configOutput 2>&1 | Out-String
Set-LastOutput $result

$configFile = Join-Path $configOutput "igcv3.conf.yml"
if (Test-Path $configFile) {
    Write-Success "igcv3.conf.yml created"
} else {
    Write-Failure "igcv3.conf.yml NOT created"
}
Pause-IfStepMode

Write-TestName "2.3 Scaffold --template config refuses overwrite"
# Overwrite file with custom content
"existing content" | Out-File -FilePath $configFile -Encoding utf8

$result = & igc scaffold --template config --out $configOutput 2>&1 | Out-String
Set-LastOutput $result

$content = Get-Content $configFile -Raw
if ($content -match "existing content") {
    Write-Success "File not overwritten without --force"
} else {
    Write-Failure "File was overwritten without --force!"
}
Pause-IfStepMode

Write-TestName "2.4 Scaffold --template config --force overwrites"
$result = & igc scaffold --template config --out $configOutput --force 2>&1 | Out-String
Set-LastOutput $result

$content = Get-Content $configFile -Raw
if ($content -notmatch "existing content" -and $content -match "logging:") {
    Write-Success "File correctly overwritten with --force"
} else {
    Write-Failure "File was NOT overwritten with --force"
}
Pause-IfStepMode

# =============================================================================
# 2.5-2.7 : --template chain (single file + no overwrite + force)
# =============================================================================

Write-TestName "2.5 Scaffold --template chain"
$chainOutput = Join-Path $scaffoldOutput "chain-only"
New-Item -ItemType Directory -Path $chainOutput -Force | Out-Null

$result = & igc scaffold --template chain --out $chainOutput 2>&1 | Out-String
Set-LastOutput $result

$chainFile = Join-Path $chainOutput "chain.conf.yml"
if (Test-Path $chainFile) {
    Write-Success "chain.conf.yml created"
} else {
    Write-Failure "chain.conf.yml NOT created"
}
Pause-IfStepMode

Write-TestName "2.6 Scaffold --template chain refuses overwrite"
"existing content" | Out-File -FilePath $chainFile -Encoding utf8

$result = & igc scaffold --template chain --out $chainOutput 2>&1 | Out-String
Set-LastOutput $result

$content = Get-Content $chainFile -Raw
if ($content -match "existing content") {
    Write-Success "File not overwritten without --force"
} else {
    Write-Failure "File was overwritten without --force!"
}
Pause-IfStepMode

Write-TestName "2.7 Scaffold --template chain --force overwrites"
$result = & igc scaffold --template chain --out $chainOutput --force 2>&1 | Out-String
Set-LastOutput $result

$content = Get-Content $chainFile -Raw
if ($content -notmatch "existing content" -and $content -match "intermediate:") {
    Write-Success "File correctly overwritten with --force"
} else {
    Write-Failure "File was NOT overwritten with --force"
}
Pause-IfStepMode

# =============================================================================
# 2.8-2.10 : --template manifest (single file + no overwrite + force)
# =============================================================================

Write-TestName "2.8 Scaffold --template manifest"
$manifestOutput = Join-Path $scaffoldOutput "manifest-only"
New-Item -ItemType Directory -Path $manifestOutput -Force | Out-Null

$result = & igc scaffold --template manifest --out $manifestOutput 2>&1 | Out-String
Set-LastOutput $result

$manifestFile = Join-Path $manifestOutput "manifest.yml"
if (Test-Path $manifestFile) {
    Write-Success "manifest.yml created"
} else {
    Write-Failure "manifest.yml NOT created"
}
Pause-IfStepMode

Write-TestName "2.9 Scaffold --template manifest refuses overwrite"
"existing content" | Out-File -FilePath $manifestFile -Encoding utf8

$result = & igc scaffold --template manifest --out $manifestOutput 2>&1 | Out-String
Set-LastOutput $result

$content = Get-Content $manifestFile -Raw
if ($content -match "existing content") {
    Write-Success "File not overwritten without --force"
} else {
    Write-Failure "File was overwritten without --force!"
}
Pause-IfStepMode

Write-TestName "2.10 Scaffold --template manifest --force overwrites"
$result = & igc scaffold --template manifest --out $manifestOutput --force 2>&1 | Out-String
Set-LastOutput $result

$content = Get-Content $manifestFile -Raw
if ($content -notmatch "existing content" -and ($content -match "cn:" -or $content -match "preset:")) {
    Write-Success "File correctly overwritten with --force"
} else {
    Write-Failure "File was NOT overwritten with --force"
}
Pause-IfStepMode

# =============================================================================
# 2.11-2.13 : --template all (all files + no overwrite + force)
# =============================================================================

Write-TestName "2.11 Scaffold --template all"
$allOutput = Join-Path $scaffoldOutput "all"
New-Item -ItemType Directory -Path $allOutput -Force | Out-Null

$result = & igc scaffold --template all --out $allOutput 2>&1 | Out-String
Set-LastOutput $result

$allConfigFile = Join-Path $allOutput "igcv3.conf.yml"
$allChainFile = Join-Path $allOutput "chain.conf.yml"
$allManifestFile = Join-Path $allOutput "manifest.yml"

$allCreated = (Test-Path $allConfigFile) -and (Test-Path $allChainFile) -and (Test-Path $allManifestFile)
if ($allCreated) {
    Write-Success "All 3 files created (igcv3.conf.yml, chain.conf.yml, manifest.yml)"
} else {
    Write-Failure "Not all files were created"
}
Pause-IfStepMode

Write-TestName "2.12 Scaffold --template all refuses overwrite"
# Overwrite one file
"existing content" | Out-File -FilePath $allConfigFile -Encoding utf8

$result = & igc scaffold --template all --out $allOutput 2>&1 | Out-String
Set-LastOutput $result

$content = Get-Content $allConfigFile -Raw
if ($content -match "existing content") {
    Write-Success "File not overwritten without --force"
} else {
    Write-Failure "File was overwritten without --force!"
}
Pause-IfStepMode

Write-TestName "2.13 Scaffold --template all --force overwrites"
$result = & igc scaffold --template all --out $allOutput --force 2>&1 | Out-String
Set-LastOutput $result

$content = Get-Content $allConfigFile -Raw
if ($content -notmatch "existing content" -and $content -match "logging:") {
    Write-Success "Files correctly overwritten with --force"
} else {
    Write-Failure "Files were NOT overwritten with --force"
}
Pause-IfStepMode

# =============================================================================
# 2.14-2.17 : --out with full file path (config, chain, manifest + reject all)
# =============================================================================

Write-TestName "2.14 Scaffold --template config --out with full file path"
$customConfigOutput = Join-Path $scaffoldOutput "custom-config"
New-Item -ItemType Directory -Path $customConfigOutput -Force | Out-Null
$customConfigFile = Join-Path $customConfigOutput "my-custom-config.yml"

$result = & igc scaffold --template config --out $customConfigFile 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $customConfigFile) {
    Write-Success "Custom filename 'my-custom-config.yml' created"
} else {
    Write-Failure "Custom filename was NOT created"
}
Pause-IfStepMode

Write-TestName "2.15 Scaffold --template chain --out with full file path"
$customChainOutput = Join-Path $scaffoldOutput "custom-chain"
New-Item -ItemType Directory -Path $customChainOutput -Force | Out-Null
$customChainFile = Join-Path $customChainOutput "my-custom-chain.yml"

$result = & igc scaffold --template chain --out $customChainFile 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $customChainFile) {
    Write-Success "Custom filename 'my-custom-chain.yml' created"
} else {
    Write-Failure "Custom filename was NOT created"
}
Pause-IfStepMode

Write-TestName "2.16 Scaffold --template manifest --out with full file path"
$customManifestOutput = Join-Path $scaffoldOutput "custom-manifest"
New-Item -ItemType Directory -Path $customManifestOutput -Force | Out-Null
$customManifestFile = Join-Path $customManifestOutput "my-custom-manifest.yml"

$result = & igc scaffold --template manifest --out $customManifestFile 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $customManifestFile) {
    Write-Success "Custom filename 'my-custom-manifest.yml' created"
} else {
    Write-Failure "Custom filename was NOT created"
}
Pause-IfStepMode

Write-TestName "2.17 Scaffold --template all --out with file path should fail"
$invalidOutput = Join-Path $scaffoldOutput "invalid-combo"
New-Item -ItemType Directory -Path $invalidOutput -Force | Out-Null
$invalidFilePath = Join-Path $invalidOutput "test.yml"

$result = & igc scaffold --template all --out $invalidFilePath 2>&1 | Out-String
Set-LastOutput $result

# Should error because --template all generates multiple files, can't use file path
if ($result -match "error|cannot|file path|multiple" -or $LASTEXITCODE -ne 0) {
    Write-Success "--out with file path + --template all rejected"
} else {
    # Alternative: check if only one file was created (which would be wrong)
    $filesCreated = (Get-ChildItem $invalidOutput -File).Count
    if ($filesCreated -eq 1) {
        Write-Failure "--out file path with --template all created only 1 file (should be rejected)"
    } elseif ($filesCreated -eq 3) {
        Write-Failure "--out file path with --template all should be rejected but created 3 files"
    } else {
        Write-Failure "--out file path with --template all: unexpected behavior"
    }
}
Pause-IfStepMode

# =============================================================================
# 2.18-2.20 : Edge cases
# =============================================================================

Write-TestName "2.18 Scaffold creates output directory if not exists"
$newDirOutput = Join-Path $scaffoldOutput "new-directory-$(Get-Random)"

$result = & igc scaffold --template config --out $newDirOutput 2>&1 | Out-String
Set-LastOutput $result

if (Test-Path $newDirOutput) {
    $newFile = Join-Path $newDirOutput "igcv3.conf.yml"
    if (Test-Path $newFile) {
        Write-Success "Output directory created + file created"
    } else {
        Write-Failure "Directory created but file missing"
    }
} else {
    Write-Failure "Output directory was NOT created"
}
Pause-IfStepMode

Write-TestName "2.19 Scaffold --template invalid value"
$result = & igc scaffold --template invalid 2>&1 | Out-String
Set-LastOutput $result

if ($result -match "Invalid|error|must be" -or $LASTEXITCODE -ne 0) {
    Write-Success "Invalid template value rejected"
} else {
    Write-Failure "Invalid template value should be rejected"
}
Pause-IfStepMode

Write-TestName "2.20 Verify --template config does NOT create other files"
$isolatedOutput = Join-Path $scaffoldOutput "isolated-config"
New-Item -ItemType Directory -Path $isolatedOutput -Force | Out-Null

$result = & igc scaffold --template config --out $isolatedOutput 2>&1 | Out-String
Set-LastOutput $result

$hasChain = Test-Path (Join-Path $isolatedOutput "chain.conf.yml")
$hasManifest = Test-Path (Join-Path $isolatedOutput "manifest.yml")

if (-not $hasChain -and -not $hasManifest) {
    Write-Success "--template config creates ONLY igcv3.conf.yml"
} else {
    Write-Failure "--template config should NOT create chain or manifest files"
}
Pause-IfStepMode
