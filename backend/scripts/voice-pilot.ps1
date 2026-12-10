param([switch]$Live)
$ErrorActionPreference = 'Stop'
$launcher = Join-Path $PSScriptRoot 'voice-pilot.cjs'
if (-not $Live) {
    & node $launcher --check
    exit $LASTEXITCODE
}

Write-Host 'One isolated synthetic interview. 20 minutes. Up to 6 Gemini dispatches and 8 Deepgram stream reservations.'
Write-Host 'Local Deepgram estimate cap $0.10. Gemini project proposal $5. Provider billing and quota still depend on the account.'
$approval = Read-Host 'After reviewing the readiness report and provider accounts, type AUTHORIZE ONE APERTURE VOICE PILOT'
if ($approval -cne 'AUTHORIZE ONE APERTURE VOICE PILOT') { throw 'Pilot authorization was not confirmed.' }
try {
    $status = & node $launcher --check | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0) { throw 'Pilot configuration check failed.' }
    if (-not $status.geminiPresent) {
        $key = Read-Host 'Gemini API key (hidden)' -AsSecureString
        try { $env:GEMINI_API_KEY = [Net.NetworkCredential]::new('', $key).Password }
        finally { $key.Dispose() }
        $enteredGemini = $true
    }
    if (-not $status.deepgramPresent) {
        $key = Read-Host 'Deepgram API key (hidden)' -AsSecureString
        try { $env:APERTURE_PILOT_DEEPGRAM_INPUT = [Net.NetworkCredential]::new('', $key).Password }
        finally { $key.Dispose() }
    }
    $env:APERTURE_PILOT_APPROVAL = $approval
    & node $launcher --live
    $result = $LASTEXITCODE
} finally {
    Remove-Item Env:APERTURE_PILOT_DEEPGRAM_INPUT, Env:APERTURE_PILOT_APPROVAL -ErrorAction SilentlyContinue
    if ($enteredGemini) { Remove-Item Env:GEMINI_API_KEY -ErrorAction SilentlyContinue }
}
exit $result
