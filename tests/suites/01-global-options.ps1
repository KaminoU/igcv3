# =============================================================================
# 01-global-options.ps1 - Test global CLI options
# =============================================================================
# Tests: -v, -h, -d, -s, -i, -l, -c
# =============================================================================

Write-TestName "1.1 Version flag (-v)"
$result = & igc -v 2>&1 | Out-String
Set-LastOutput $result
if ($result -match '\d+\.\d+\.\d+') {
    Write-Success "Version displayed: $($result.Trim())"
} else {
    Write-Failure "Version not displayed correctly"
}
Pause-IfStepMode

Write-TestName "1.2 Version flag (--version)"
$result = & igc --version 2>&1 | Out-String
Set-LastOutput $result
if ($result -match '\d+\.\d+\.\d+') {
    Write-Success "Version displayed: $($result.Trim())"
} else {
    Write-Failure "Version not displayed correctly"
}
Pause-IfStepMode

Write-TestName "1.3 Help flag (-h)"
$result = & igc -h 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Usage:' -and $result -match 'Commands:') {
    Write-Success "Help displayed with Usage and Commands sections"
} else {
    Write-Failure "Help not displayed correctly"
}
Pause-IfStepMode

Write-TestName "1.4 Help flag (--help)"
$result = & igc --help 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'scaffold' -and $result -match 'generate' -and $result -match 'inspect') {
    Write-Success "Help lists all main commands"
} else {
    Write-Failure "Help missing some commands"
}
Pause-IfStepMode

Write-TestName "1.5 Info flag (-i)"
$result = & igc -i 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'igcv3|Node|Platform') {
    Write-Success "Info displayed system information"
} else {
    Write-Failure "Info not working correctly"
}
Pause-IfStepMode

Write-TestName "1.6 Info flag (--info)"
$result = & igc --info 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'igcv3|Node|Platform') {
    Write-Success "Info displayed system information"
} else {
    Write-Failure "Info not working correctly"
}
Pause-IfStepMode

Write-TestName "1.7 Silent flag suppresses banner"
$resultNormal = & igc --help 2>&1 | Out-String
$resultSilent = & igc --silent --help 2>&1 | Out-String
Set-LastOutput "Normal:`n$resultNormal`n`nSilent:`n$resultSilent"
# Note: With current implementation, -s might need to be before subcommand
# This test validates the flag is recognized
if ($resultSilent -match 'Usage:') {
    Write-Success "Silent flag accepted, help still works"
} else {
    Write-Failure "Silent flag caused issues"
}
Pause-IfStepMode

Write-TestName "1.8 Debug flag (-d)"
# Debug should show more verbose output
$result = & igc -d --help 2>&1 | Out-String
Set-LastOutput $result
# Just verify it doesn't crash
if ($result -match 'Usage:') {
    Write-Success "Debug flag accepted"
} else {
    Write-Failure "Debug flag caused issues"
}
Pause-IfStepMode

Write-TestName "1.9 Unknown command shows error"
$result = & igc unknowncommand 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'error|unknown|invalid' -or $LASTEXITCODE -ne 0) {
    Write-Success "Unknown command handled correctly"
} else {
    Write-Failure "Unknown command should show error"
}
Pause-IfStepMode

Write-TestName "1.10 Subcommand help (scaffold --help)"
$result = & igc scaffold --help 2>&1 | Out-String
Set-LastOutput $result
if ($result -match '--template' -and $result -match '--force') {
    Write-Success "Scaffold help shows options"
} else {
    Write-Failure "Scaffold help missing options"
}
Pause-IfStepMode

Write-TestName "1.11 Subcommand help (generate --help)"
$result = & igc generate --help 2>&1 | Out-String
Set-LastOutput $result
if ($result -match '--preset' -and $result -match '--out') {
    Write-Success "Generate help shows options"
} else {
    Write-Failure "Generate help missing options"
}
Pause-IfStepMode

Write-TestName "1.12 Subcommand help (get --help)"
$result = & igc get --help 2>&1 | Out-String
Set-LastOutput $result
if ($result -match '--port' -and $result -match '--chain') {
    Write-Success "Get help shows options"
} else {
    Write-Failure "Get help missing options"
}
Pause-IfStepMode

Write-TestName "1.13 Subcommand help (bundle --help)"
$result = & igc bundle --help 2>&1 | Out-String
Set-LastOutput $result
if ($result -match '--chain' -and $result -match '--intermediate') {
    Write-Success "Bundle help shows options"
} else {
    Write-Failure "Bundle help missing options"
}
Pause-IfStepMode

Write-TestName "1.14 Subcommand help (inspect --help)"
$result = & igc inspect --help 2>&1 | Out-String
Set-LastOutput $result
if ($result -match '--format' -and $result -match '--fingerprint') {
    Write-Success "Inspect help shows options"
} else {
    Write-Failure "Inspect help missing options"
}
Pause-IfStepMode

Write-TestName "1.15 Alias 'read' works for inspect"
$result = & igc read --help 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Inspect' -or $result -match '--format') {
    Write-Success "Alias 'read' works for inspect"
} else {
    Write-Failure "Alias 'read' not working"
}
Pause-IfStepMode

Write-TestName "1.16 Alias 'gen' works for generate"
$result = & igc gen --help 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Generate' -or $result -match '--preset') {
    Write-Success "Alias 'gen' works for generate"
} else {
    Write-Failure "Alias 'gen' not working"
}
Pause-IfStepMode

Write-TestName "1.17 Log level flag (-l debug)"
$result = & igc -l debug --help 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Usage:') {
    Write-Success "Log level 'debug' accepted"
} else {
    Write-Failure "Log level flag caused issues"
}
Pause-IfStepMode

Write-TestName "1.18 Log level flag (--log-level info)"
$result = & igc --log-level info --help 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'Usage:') {
    Write-Success "Log level 'info' accepted"
} else {
    Write-Failure "Log level flag caused issues"
}
Pause-IfStepMode

Write-TestName "1.19 Log level invalid value"
$result = & igc --log-level invalid --help 2>&1 | Out-String
Set-LastOutput $result
if ($result -match 'error|invalid|choice') {
    Write-Success "Invalid log level rejected correctly"
} else {
    Write-Failure "Invalid log level should be rejected"
}
Pause-IfStepMode
