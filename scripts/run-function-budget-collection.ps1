$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $taskRoot
# Fixed approval window: eight Eastern calendar days; never collect past it.
if ((Get-Date) -lt [datetime]'2026-12-01T00:00:00' -or (Get-Date) -ge [datetime]'2026-12-09T00:00:00') { exit 0 }
$taskNow = Get-Date
$lastDueSlot = @($taskNow.Date.AddHours(11).AddMinutes(15), $taskNow.Date.AddHours(23).AddMinutes(15), $taskNow.Date.AddDays(-1).AddHours(23).AddMinutes(15)) | Where-Object { $_ -le $taskNow -and $_ -ge [datetime]'2026-12-01T00:00:00' } | Sort-Object -Descending | Select-Object -First 1
if (-not $lastDueSlot) { exit 0 }
$latestRecord = Join-Path $taskRoot 'tmp/function-budget-accounting/latest.json'
if (Test-Path -LiteralPath $latestRecord) {
    $lastCollection = (Get-Content -LiteralPath $latestRecord -Raw | ConvertFrom-Json).collectedAt
    if ($lastCollection -and ([datetimeoffset]::Parse($lastCollection)).LocalDateTime -ge $lastDueSlot) { exit 0 }
}
& 'C:\Program Files\nodejs\node.exe' (Join-Path $PSScriptRoot 'collect-function-budget.mjs')
exit $LASTEXITCODE
