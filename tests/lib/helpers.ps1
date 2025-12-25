# =============================================================================
# helpers.ps1 - Common test utilities for igcv3 CLI integration tests
# =============================================================================

# --- Configuration ---
$script:TestsPassed = 0
$script:TestsFailed = 0
$script:TestsSkipped = 0
$script:StepMode = $false
$script:VerboseMode = $false
$script:LogFile = $null
$script:StartTime = $null
$script:LastOutput = $null

# --- Colors & Formatting ---
function Write-Section {
    param([string]$Title)
    $separator = "=" * 80
    $msg = "`n$separator`n $Title`n$separator"
    Write-Host $msg -ForegroundColor Cyan
    if ($script:LogFile) { Add-Content -Path $script:LogFile -Value $msg }
}

function Write-TestName {
    param([string]$Description)
    $msg = "`n>>> $Description"
    Write-Host $msg -ForegroundColor Yellow
    if ($script:LogFile) { Add-Content -Path $script:LogFile -Value $msg }
}

function Write-Success {
    param([string]$Message)
    $msg = "[PASS] $Message"
    Write-Host $msg -ForegroundColor Green
    if ($script:LogFile) { Add-Content -Path $script:LogFile -Value $msg }
    $script:TestsPassed++

    # Show command output in verbose mode
    if ($script:VerboseMode -and $script:LastOutput) {
        Write-Host "`n--- Command Output ---" -ForegroundColor DarkGray
        Write-Host $script:LastOutput -ForegroundColor DarkGray
        Write-Host "--- End Output ---`n" -ForegroundColor DarkGray
    }
}

function Write-Failure {
    param([string]$Message)
    $msg = "[FAIL] $Message"
    Write-Host $msg -ForegroundColor Red
    if ($script:LogFile) { Add-Content -Path $script:LogFile -Value $msg }
    $script:TestsFailed++

    # Always show command output on failure
    if ($script:LastOutput) {
        Write-Host "`n--- Command Output ---" -ForegroundColor DarkGray
        Write-Host $script:LastOutput -ForegroundColor DarkGray
        Write-Host "--- End Output ---`n" -ForegroundColor DarkGray
    }
}

function Write-Skip {
    param([string]$Message)
    $msg = "[SKIP] $Message"
    Write-Host $msg -ForegroundColor DarkGray
    if ($script:LogFile) { Add-Content -Path $script:LogFile -Value $msg }
    $script:TestsSkipped++
}

function Write-Info {
    param([string]$Message)
    Write-Host "     $Message" -ForegroundColor Gray
    if ($script:LogFile) { Add-Content -Path $script:LogFile -Value "     $Message" }
}

function Write-CommandOutput {
    param([string]$Output)
    if ($script:LogFile) { Add-Content -Path $script:LogFile -Value $Output }
    Write-Host $Output -ForegroundColor DarkGray
}

# --- Step Mode ---
function Pause-IfStepMode {
    if ($script:StepMode) {
        Write-Host "`nPress Enter to continue (or 'q' to quit)..." -ForegroundColor DarkYellow
        $key = Read-Host
        if ($key -eq 'q') {
            Write-Host "Test run aborted by user." -ForegroundColor Yellow
            Show-Summary
            exit 0
        }
    }
}

function Pause-AfterSection {
    if ($script:StepMode) {
        Write-Host "`n--- End of section. Press Enter to continue ---" -ForegroundColor DarkCyan
        Read-Host
    }
}

# --- Checksum Verification ---
function Get-FileChecksum {
    param([string]$FilePath)
    if (-not (Test-Path $FilePath)) {
        return $null
    }
    return (Get-FileHash -Path $FilePath -Algorithm SHA256).Hash
}

function Test-Checksum {
    param(
        [string]$FilePath,
        [string]$ExpectedHash,
        [string]$Description,
        [string]$SourceName = ""
    )

    $actualHash = Get-FileChecksum -FilePath $FilePath
    $fileName = Split-Path $FilePath -Leaf

    if (-not $actualHash) {
        Write-Failure "$Description - File not found: $FilePath"
        return $false
    }

    if ($actualHash -eq $ExpectedHash) {
        Write-Success "$Description - Checksum OK"
        if ($SourceName) {
            Write-Info "  SHA256 source ($SourceName): $ExpectedHash"
        } else {
            Write-Info "  SHA256 expected: $ExpectedHash"
        }
        Write-Info "  SHA256 generated ($fileName): $actualHash"
        return $true
    } else {
        Write-Failure "$Description - Checksum mismatch!"
        if ($SourceName) {
            Write-Info "  SHA256 source ($SourceName): $ExpectedHash"
        } else {
            Write-Info "  SHA256 expected: $ExpectedHash"
        }
        Write-Info "  SHA256 generated ($fileName): $actualHash"
        return $false
    }
}

# --- File Assertions ---
function Test-FileExists {
    param(
        [string]$FilePath,
        [string]$Description
    )

    if (Test-Path $FilePath) {
        Write-Success "$Description - File exists"
        return $true
    } else {
        Write-Failure "$Description - File NOT found: $FilePath"
        return $false
    }
}

function Test-FileContains {
    param(
        [string]$FilePath,
        [string]$Pattern,
        [string]$Description
    )

    if (-not (Test-Path $FilePath)) {
        Write-Failure "$Description - File not found: $FilePath"
        return $false
    }

    $content = Get-Content $FilePath -Raw
    if ($content -match $Pattern) {
        Write-Success "$Description - Pattern found"
        return $true
    } else {
        Write-Failure "$Description - Pattern NOT found: $Pattern"
        return $false
    }
}

function Test-FileNotEmpty {
    param(
        [string]$FilePath,
        [string]$Description
    )

    if (-not (Test-Path $FilePath)) {
        Write-Failure "$Description - File not found: $FilePath"
        return $false
    }

    $size = (Get-Item $FilePath).Length
    if ($size -gt 0) {
        Write-Success "$Description - File not empty ($size bytes)"
        return $true
    } else {
        Write-Failure "$Description - File is EMPTY"
        return $false
    }
}

# --- Command Execution ---
function Invoke-IgcCommand {
    param(
        [string]$Arguments,
        [string]$Description,
        [switch]$ExpectSuccess,
        [switch]$ExpectFailure,
        [string]$ExpectOutput
    )

    Write-TestName $Description
    Write-Info "Command: igc $Arguments"

    $output = & igc $Arguments.Split(' ') 2>&1 | Out-String
    $exitCode = $LASTEXITCODE

    Write-CommandOutput $output

    if ($ExpectSuccess -and $exitCode -eq 0) {
        Write-Success "$Description - Command succeeded"
    } elseif ($ExpectFailure -and $exitCode -ne 0) {
        Write-Success "$Description - Command failed as expected"
    } elseif ($ExpectSuccess -and $exitCode -ne 0) {
        Write-Failure "$Description - Command failed unexpectedly (exit code: $exitCode)"
    } elseif ($ExpectFailure -and $exitCode -eq 0) {
        Write-Failure "$Description - Command should have failed but succeeded"
    }

    if ($ExpectOutput -and $output -notmatch $ExpectOutput) {
        Write-Failure "$Description - Expected output pattern not found: $ExpectOutput"
    }

    Pause-IfStepMode

    return @{
        Output = $output
        ExitCode = $exitCode
    }
}

# --- Output Capture ---
function Set-LastOutput {
    param([string]$Output)
    $script:LastOutput = $Output
}

function Clear-LastOutput {
    $script:LastOutput = $null
}

# --- Setup & Teardown ---
function Initialize-TestRun {
    param(
        [switch]$Step,
        [switch]$Verbose,
        [string]$LogPath
    )

    $script:StepMode = $Step
    $script:VerboseMode = $Verbose
    $script:StartTime = Get-Date
    $script:TestsPassed = 0
    $script:TestsFailed = 0
    $script:TestsSkipped = 0

    if ($LogPath) {
        $script:LogFile = $LogPath
        # Create/clear log file
        Set-Content -Path $script:LogFile -Value "# igcv3 CLI Test Run - $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')`n"
    }

    Write-Host "`n" -NoNewline
    Write-Host ("=" * 80) -ForegroundColor Magenta
    Write-Host " igcv3 CLI Integration Tests" -ForegroundColor Magenta
    Write-Host " Started: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')" -ForegroundColor Magenta
    Write-Host " Mode: $(if ($Step) { 'Step-by-Step' } elseif ($Verbose) { 'Verbose' } else { 'Continuous' })" -ForegroundColor Magenta
    Write-Host ("=" * 80) -ForegroundColor Magenta
}

function Show-Summary {
    $endTime = Get-Date
    $duration = $endTime - $script:StartTime

    Write-Host "`n" -NoNewline
    Write-Host ("=" * 80) -ForegroundColor Magenta
    Write-Host " TEST SUMMARY" -ForegroundColor Magenta
    Write-Host ("=" * 80) -ForegroundColor Magenta

    Write-Host "`n  Passed:  " -NoNewline -ForegroundColor White
    Write-Host $script:TestsPassed -ForegroundColor Green

    Write-Host "  Failed:  " -NoNewline -ForegroundColor White
    Write-Host $script:TestsFailed -ForegroundColor $(if ($script:TestsFailed -gt 0) { 'Red' } else { 'Green' })

    Write-Host "  Skipped: " -NoNewline -ForegroundColor White
    Write-Host $script:TestsSkipped -ForegroundColor Yellow

    Write-Host "`n  Duration: $($duration.ToString('mm\:ss\.fff'))" -ForegroundColor Gray

    if ($script:LogFile) {
        Write-Host "  Log file: $script:LogFile" -ForegroundColor Gray
    }

    Write-Host "`n" -NoNewline
    if ($script:TestsFailed -eq 0) {
        Write-Host ("=" * 80) -ForegroundColor Green
        Write-Host " ALL TESTS PASSED!" -ForegroundColor Green
        Write-Host ("=" * 80) -ForegroundColor Green
    } else {
        Write-Host ("=" * 80) -ForegroundColor Red
        Write-Host " SOME TESTS FAILED!" -ForegroundColor Red
        Write-Host ("=" * 80) -ForegroundColor Red
    }
}

# --- Directory Management ---
function Initialize-TestDirectory {
    param([string]$Path)

    if (Test-Path $Path) {
        Remove-Item -Path $Path -Recurse -Force
    }
    New-Item -ItemType Directory -Path $Path -Force | Out-Null
    Write-Info "Created test directory: $Path"
}

function Remove-TestDirectory {
    param([string]$Path)

    if (Test-Path $Path) {
        Remove-Item -Path $Path -Recurse -Force
        Write-Info "Cleaned up test directory: $Path"
    }
}
