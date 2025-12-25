# =============================================================================
# main.ps1 - igcv3 CLI Integration Test Runner
# =============================================================================
# Usage:
#   .\main.ps1                  # Run all tests continuously (no log file)
#   .\main.ps1 -Step            # Run step-by-step (pause after each test)
#   .\main.ps1 -Suite 01        # Run only suite 01-global-options
#   .\main.ps1 -Verbose         # Show full command output on each test
#   .\main.ps1 -Log             # Create log file in output/
#   .\main.ps1 -NoCleanup       # Keep test artifacts after successful run
# =============================================================================

param(
    [switch]$Step,
    [switch]$Verbose,
    [switch]$Log,
    [switch]$NoCleanup,
    [string]$Suite = ""
)

# Force UTF-8 encoding for proper emoji display
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

# Suppress banner and screen clear during tests
$env:IGC_NO_BANNER = "1"
$env:IGC_NO_CLEAR = "1"

# --- Setup ---
$ErrorActionPreference = "Continue"
$TestsRoot = $PSScriptRoot
$OutputDir = Join-Path $TestsRoot "output"
$FixturesDir = Join-Path $TestsRoot "fixtures"
$SuitesDir = Join-Path $TestsRoot "suites"

# Load helpers
. (Join-Path $TestsRoot "lib\helpers.ps1")

# Initialize log file only if -Log is specified
$logPath = $null
if ($Log) {
    $timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
    $logPath = Join-Path $OutputDir "test-run-$timestamp.log"
}

# Create output directory
if (-not (Test-Path $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}

# Initialize test run
Initialize-TestRun -Step:$Step -Verbose:$Verbose -LogPath $logPath

# --- Verify Prerequisites ---
Write-Section "PREREQUISITES CHECK"

Write-TestName "Checking igc command availability"
$igcPath = Get-Command igc -ErrorAction SilentlyContinue
if ($igcPath) {
    Write-Success "igc command found: $($igcPath.Source)"
} else {
    Write-Failure "igc command not found! Run 'npm link' in the igcv3 project first."
    exit 1
}

Write-TestName "Checking igc version"
$version = & igc --version 2>&1
Write-Info "Version: $version"
Write-Success "igc is responding"

Pause-IfStepMode

# --- Run Test Suites ---
$suiteFiles = Get-ChildItem -Path $SuitesDir -Filter "*.ps1" | Sort-Object Name

if ($Suite) {
    # Filter to specific suite
    $suiteFiles = $suiteFiles | Where-Object { $_.Name -match "^$Suite" }
    if ($suiteFiles.Count -eq 0) {
        Write-Host "No suite matching '$Suite' found." -ForegroundColor Red
        exit 1
    }
}

foreach ($suiteFile in $suiteFiles) {
    Write-Section "SUITE: $($suiteFile.BaseName)"

    # Pass context to suite
    $suiteContext = @{
        OutputDir = $OutputDir
        FixturesDir = $FixturesDir
        TestsRoot = $TestsRoot
    }

    # Execute suite
    try {
        . $suiteFile.FullName
    } catch {
        Write-Failure "Suite $($suiteFile.Name) threw an error: $_"
    }

    Pause-AfterSection
}

# --- Cleanup environment variables ---
Remove-Item Env:IGC_NO_BANNER -ErrorAction SilentlyContinue
Remove-Item Env:IGC_NO_CLEAR -ErrorAction SilentlyContinue

# --- Summary ---
Show-Summary

# --- Cleanup Test Artifacts (only if all tests passed and -NoCleanup not specified) ---
if ($script:TestsFailed -eq 0 -and -not $NoCleanup) {
    Write-Host ""
    Write-Host "🧹 Cleaning up test artifacts..." -ForegroundColor Cyan

    # Define paths to clean (relative to project root)
    $projectRoot = Split-Path -Parent $TestsRoot
    $pathsToRemoveCompletely = @(
        (Join-Path $projectRoot "certs"),
        (Join-Path $projectRoot "output"),
        (Join-Path $projectRoot "archive")
    )

    $cleanedCount = 0

    # Remove complete directories (not tracked in git)
    foreach ($cleanPath in $pathsToRemoveCompletely) {
        if (Test-Path $cleanPath) {
            try {
                Remove-Item -Path $cleanPath -Recurse -Force -ErrorAction Stop
                $relativePath = $cleanPath.Replace($projectRoot, ".").TrimStart("\")
                Write-Host "  ✓ Removed: $relativePath" -ForegroundColor Green
                $cleanedCount++
            } catch {
                Write-Host "  ⚠ Failed to remove: $cleanPath - $_" -ForegroundColor Yellow
            }
        }
    }

    # Clean tests/output content but keep directory and .gitkeep
    if (Test-Path $OutputDir) {
        try {
            $items = Get-ChildItem -Path $OutputDir -Exclude ".gitkeep" -ErrorAction Stop
            if ($items.Count -gt 0) {
                $items | Remove-Item -Recurse -Force -ErrorAction Stop
                $relativePath = $OutputDir.Replace($projectRoot, ".").TrimStart("\")
                Write-Host "  ✓ Cleaned: $relativePath (kept .gitkeep)" -ForegroundColor Green
                $cleanedCount++
            }
        } catch {
            Write-Host "  ⚠ Failed to clean: $OutputDir - $_" -ForegroundColor Yellow
        }
    }

    if ($cleanedCount -eq 0) {
        Write-Host "  (No artifacts to clean)" -ForegroundColor Gray
    }

    Write-Host ""
    Write-Host "💡 Tip: Use -NoCleanup to keep test artifacts for investigation" -ForegroundColor Gray
} elseif ($script:TestsFailed -eq 0 -and $NoCleanup) {
    Write-Host ""
    Write-Host "📦 Test artifacts preserved (-NoCleanup enabled)" -ForegroundColor Cyan
    Write-Host "  • tests/output/" -ForegroundColor Gray
    Write-Host "  • ./certs/ (if created)" -ForegroundColor Gray
    Write-Host "  • ./output/ (if created)" -ForegroundColor Gray
}

# Return exit code based on failures
if ($script:TestsFailed -gt 0) {
    exit 1
} else {
    exit 0
}
